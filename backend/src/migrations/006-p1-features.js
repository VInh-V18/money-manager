import { DataTypes } from "sequelize";

/**
 * P1: doi soat vi, da tien te, vi chia se.
 * Bang moi (wallet_reconciliations, exchange_rates, wallet_members...) do sequelize.sync() tao;
 * migration nay them cot vao bang da co va dien gia tri cho du lieu cu.
 */
const ensureColumn = async (qi, table, column, spec) => {
  let desc;
  try {
    desc = await qi.describeTable(table);
  } catch {
    return false; // bang chua ton tai -> sequelize.sync() se tao day du
  }
  if (desc[column]) return false;
  await qi.addColumn(table, column, spec);
  return true;
};

export const up = async ({ context: qi }) => {
  // AI co them loai de xuat "tao khoan chi co dinh"
  const actions = await qi.describeTable("ai_pending_actions").catch(() => null);
  if (actions?.kind && !String(actions.kind.type).includes("create_fixed_expense")) {
    await qi.changeColumn("ai_pending_actions", "kind", {
      type: DataTypes.ENUM("create_transaction", "transfer", "goal_contribution", "debt_payment", "create_fixed_expense"),
      allowNull: false,
    });
  }
  await ensureColumn(qi, "wallets", "lastReconciledAt", { type: DataTypes.DATEONLY, allowNull: true });
  await ensureColumn(qi, "users", "baseCurrency", { type: DataTypes.STRING(3), allowNull: false, defaultValue: "VND" });
  await ensureColumn(qi, "wallet_transfers", "toAmount", { type: DataTypes.DECIMAL(18, 2), allowNull: true });
  await ensureColumn(qi, "wallet_transfers", "exchangeRate", { type: DataTypes.DECIMAL(24, 10), allowNull: true });
  await ensureColumn(qi, "transactions", "fxRate", { type: DataTypes.DECIMAL(24, 10), allowNull: true });
  await ensureColumn(qi, "transactions", "createdByUserId", { type: DataTypes.INTEGER, allowNull: true });
  const addedBase = await ensureColumn(qi, "transactions", "baseAmount", { type: DataTypes.DECIMAL(18, 2), allowNull: true });
  if (addedBase) {
    // Du lieu cu: vi cung tien te chinh cua user -> baseAmount = amount (ty gia 1).
    // Vi ngoai te (neu co) de NULL: job ty gia se quy doi khi co ty gia.
    await qi.sequelize.query(
      `UPDATE transactions t
         JOIN wallets w ON w.id = t.walletId
         JOIN users u ON u.id = t.userId
          SET t.baseAmount = t.amount, t.fxRate = 1
        WHERE UPPER(COALESCE(w.currency, 'VND')) = u.baseCurrency`
    );
  }
};

export const down = async ({ context: qi }) => {
  for (const [table, column] of [
    ["wallets", "lastReconciledAt"],
    ["users", "baseCurrency"],
    ["wallet_transfers", "toAmount"],
    ["wallet_transfers", "exchangeRate"],
    ["transactions", "baseAmount"],
    ["transactions", "fxRate"],
    ["transactions", "createdByUserId"],
  ]) {
    await qi.removeColumn(table, column).catch(() => {});
  }
};
