import sequelize from "../config/database.js";
import { runMigrations } from "../utils/migrator.js";
import { logger } from "../utils/logger.js";

/*
 * Khoi tao / nang cap schema khi server khoi dong:
 *   1. sequelize.sync()  - tao BANG MOI (khong sua cot bang cu) va tu them INDEX con thieu cua model
 *   2. runMigrations()   - them cot / sua kieu cho bang da co (src/migrations, chay 1 lan)
 *   3. ensureIndexes()   - index tren cot do migration them (khong khai bao trong model, xem schema-upgrade.test.js)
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

export const syncModels = async ({ force = false } = {}) => {
  // Tạo bảng mới nếu chưa có (an toàn, không xóa cột)
  await sequelize.sync({ alter: false, force });
  // Chạy migration để thêm cột mới vào bảng đã có
  await runMigrations();
  await ensureIndexes();
  logger.info("✓ Đồng bộ bảng thành công");
};
