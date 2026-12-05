import sequelize from "../config/database.js";
import { runMigrations } from "../utils/migrator.js";
import { logger } from "../utils/logger.js";

/*
 * Khoi tao / nang cap schema khi server khoi dong - dung cho ca DB moi lan DB production cu:
 *   1. sequelize.sync()   - tao BANG MOI (du cot + index). Bang DA CO: tam an index khai bao trong model,
 *                           vi sync() van them index con thieu cho bang cu ngay ca khi COT cua index chua co
 *                           (cot do migration them o buoc 2) -> "Key column ... doesn't exist", server khong len.
 *   2. runMigrations()    - them cot / sua du lieu cho bang da co (src/migrations, moi file chay 1 lan)
 *   3. ensureModelIndexes - them index cua model con thieu tren bang cu (luc nay cot da du)
 *      ensureIndexes      - index rieng khong khai bao trong model
 * Kiem chung: test/integration/schema-upgrade.test.js va scripts/upgrade-check.mjs (CI: production -> ban moi).
 */

/**
 * Tao index neu chua co. Truoc day dung "CREATE INDEX IF NOT EXISTS" - chi MariaDB hieu,
 * MySQL 8 (Aiven, CI) bao loi cu phap va loi bi nuot -> index khong bao gio duoc tao.
 */
const ensureIndex = async (tableName, indexName, columns, { unique = false } = {}) => {
  try {
    const [rows] = await sequelize.query(
      "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1",
      { replacements: [tableName, indexName] }
    );
    if (rows.length) return;
    await sequelize.query(`CREATE ${unique ? "UNIQUE " : ""}INDEX \`${indexName}\` ON \`${tableName}\` (${columns.join(", ")})`);
  } catch (err) {
    logger.warn(`[DB] Không tạo được index ${indexName} trên ${tableName}: ${err.message}`);
  }
};

const ensureIndexes = async () => {
  await Promise.all([
    ensureIndex("budgets",          "idx_budgets_user_active",       ["`userId`", "`isActive`"]),
    ensureIndex("debts",            "idx_debts_user_status_due",     ["`userId`", "`status`", "`dueDate`"]),
    ensureIndex("financial_goals",  "idx_goals_user_status",         ["`userId`", "`status`"]),
    ensureIndex("notifications",    "idx_notifications_user_read",   ["`userId`", "`isRead`"]),
    ensureIndex("ai_chat_sessions", "idx_ai_sessions_user_updated",  ["`userId`", "`updatedAt`"]),
    ensureIndex("transactions",     "idx_tx_user_date_type",         ["`userId`", "`transactionDate`", "`type`"]),
    // cot them o migration 012 -> index tao SAU migration
    ensureIndex("debts",            "idx_debts_payment_code",        ["`userId`", "`paymentCode`"]),
    ensureIndex("debts",            "idx_debts_bill_split",          ["`billSplitId`"]),
  ]);
};

/** Ten bang hien co (showAllTables tra chuoi hoac { tableName } tuy dialect) */
const existingTables = async () =>
  new Set((await sequelize.getQueryInterface().showAllTables()).map((t) => (typeof t === "string" ? t : t.tableName)));

const indexSignature = (fields = []) => fields.map((f) => (typeof f === "string" ? f : f.attribute || f.name)).join(",");

/** Buoc 3: index khai bao trong model ma bang cu chua co (so theo ten hoac theo danh sach cot) */
const ensureModelIndexes = async (tables) => {
  const qi = sequelize.getQueryInterface();
  for (const model of Object.values(sequelize.models)) {
    const table = model.getTableName();
    const declared = model._indexes || [];
    if (!tables.has(table) || !declared.length) continue;
    const existing = await qi.showIndex(table);
    const names = new Set(existing.map((i) => i.name));
    const signatures = new Set(existing.map((i) => indexSignature(i.fields)));
    for (const index of declared) {
      if (names.has(index.name) || signatures.has(indexSignature(index.fields))) continue;
      try {
        await qi.addIndex(table, { ...index });
        logger.info(`[DB] Đã thêm index ${index.name} trên ${table}`);
      } catch (err) {
        // vd du lieu cu trung voi index unique: bao de xu ly, khong chan khoi dong
        logger.warn(`[DB] Không thêm được index ${index.name} trên ${table}: ${err.message}`);
      }
    }
  }
};

export const syncModels = async ({ force = false } = {}) => {
  const tablesBefore = force ? new Set() : await existingTables();
  const hidden = [];
  for (const model of Object.values(sequelize.models)) {
    if (tablesBefore.has(model.getTableName()) && model._indexes?.length) {
      hidden.push([model, model._indexes]);
      model._indexes = [];
    }
  }
  try {
    await sequelize.sync({ alter: false, force });
  } finally {
    for (const [model, indexes] of hidden) model._indexes = indexes;
  }
  await runMigrations();
  await ensureModelIndexes(tablesBefore);
  await ensureIndexes();
  logger.info("✓ Đồng bộ bảng thành công");
};
