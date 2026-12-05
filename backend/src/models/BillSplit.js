import { DataTypes } from "sequelize";

/**
 * Chia tien nhom: minh tra ca hoa don (1 giao dich chi = dung so tien ngan hang tru),
 * moi nguoi con lai thanh 1 khoan "nguoi khac no minh" (debts.billSplitId) kem ma QR de tra.
 */
export default (sequelize) =>
  sequelize.define(
    "BillSplit",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      walletId: { type: DataTypes.INTEGER, allowNull: false },
      transactionId: { type: DataTypes.INTEGER, allowNull: true },
      title: { type: DataTypes.STRING(120), allowNull: false },
      totalAmount: { type: DataTypes.DECIMAL(18, 2), allowNull: false },
      myShare: { type: DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
      splitDate: { type: DataTypes.DATEONLY, allowNull: false },
      note: { type: DataTypes.STRING(500), allowNull: true },
    },
    { tableName: "bill_splits", timestamps: true, indexes: [{ fields: ["userId", "splitDate"] }] }
  );
