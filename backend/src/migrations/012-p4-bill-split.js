import { DataTypes } from "sequelize";

/** P4 chia tien + VietQR: khoan no gan voi lan chia tien + ma doi soat chuyen khoan */
export const up = async ({ context: qi }) => {
  const desc = await qi.describeTable("debts").catch(() => null);
  if (!desc) return;
  if (!desc.billSplitId) await qi.addColumn("debts", "billSplitId", { type: DataTypes.INTEGER, allowNull: true });
  if (!desc.paymentCode) await qi.addColumn("debts", "paymentCode", { type: DataTypes.STRING(12), allowNull: true });
};

export const down = async ({ context: qi }) => {
  await qi.removeColumn("debts", "paymentCode").catch(() => {});
  await qi.removeColumn("debts", "billSplitId").catch(() => {});
};
