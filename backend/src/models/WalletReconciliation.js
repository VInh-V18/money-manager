import { DataTypes } from "sequelize";

/**
 * Lich su doi soat so du vi: so du he thong luc doi soat, so du thuc te nguoi dung
 * nhap, chenh lech va cach xu ly (chi dieu chinh so du / ghi thanh giao dich).
 */
export default (sequelize) =>
  sequelize.define(
    "WalletReconciliation",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      walletId: { type: DataTypes.INTEGER, allowNull: false },
      previousBalance: { type: DataTypes.DECIMAL(18, 2), allowNull: false },
      actualBalance: { type: DataTypes.DECIMAL(18, 2), allowNull: false },
      difference: { type: DataTypes.DECIMAL(18, 2), allowNull: false },
      mode: { type: DataTypes.ENUM("matched", "adjust", "transaction"), allowNull: false },
      transactionId: { type: DataTypes.INTEGER, allowNull: true },
      note: { type: DataTypes.STRING(500), allowNull: true },
      reconciledAt: { type: DataTypes.DATEONLY, allowNull: false },
    },
    {
      tableName: "wallet_reconciliations",
      timestamps: true,
      updatedAt: false,
      indexes: [{ fields: ["walletId", "createdAt"] }, { fields: ["userId"] }],
    }
  );
