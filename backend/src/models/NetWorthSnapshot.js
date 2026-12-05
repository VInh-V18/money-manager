import { DataTypes } from "sequelize";

/** Gia tri tai san rong theo thang (1 dong / nguoi / thang; cap nhat lien tuc trong thang -> cuoi thang la chot) */
export default (sequelize) =>
  sequelize.define(
    "NetWorthSnapshot",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      month: { type: DataTypes.DATEONLY, allowNull: false },
      currency: { type: DataTypes.STRING(3), allowNull: false },
      wallets: { type: DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
      assets: { type: DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
      receivables: { type: DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
      liabilities: { type: DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
      payables: { type: DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
      netWorth: { type: DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
    },
    { tableName: "net_worth_snapshots", timestamps: true, indexes: [{ name: "uq_net_worth_month", unique: true, fields: ["userId", "month"] }] }
  );
