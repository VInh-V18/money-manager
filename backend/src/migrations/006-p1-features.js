import { DataTypes } from "sequelize";

/**
 * P1: doi soat vi, da tien te, vi chia se.
 * Bang moi (wallet_reconciliations, exchange_rates, wallet_members...) do sequelize.sync() tao;
 * migration nay chi them cot vao bang da co.
 */
const ensureColumn = async (qi, table, column, spec) => {
  let desc;
  try {
    desc = await qi.describeTable(table);
  } catch {
    return; // bang chua ton tai -> sequelize.sync() se tao day du
  }
  if (!desc[column]) await qi.addColumn(table, column, spec);
};

export const up = async ({ context: qi }) => {
  await ensureColumn(qi, "wallets", "lastReconciledAt", { type: DataTypes.DATEONLY, allowNull: true });
};

export const down = async ({ context: qi }) => {
  await qi.removeColumn("wallets", "lastReconciledAt").catch(() => {});
};
