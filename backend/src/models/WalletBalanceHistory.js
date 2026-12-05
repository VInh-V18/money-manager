/**
 * Bang wallet_balance_histories: so cai bien dong so du - moi lan so du vi doi deu ghi 1 dong
 * (truoc, thay doi, sau, ly do, ban ghi gay ra). Dung de doi soat va kiem tra so du khong bi lech.
 */

import { DataTypes } from "sequelize";

export default (sequelize) => {
  const WalletBalanceHistory = sequelize.define(
    "WalletBalanceHistory",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      walletId: { type: DataTypes.INTEGER, allowNull: false },
      beforeBalance: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
      amountChanged: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
      afterBalance: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
      reason: { type: DataTypes.STRING(100), allowNull: false },  // vd transaction_create, transfer_out, reconcile
      referenceType: { type: DataTypes.STRING(50), allowNull: true },  // loai ban ghi gay ra bien dong (transaction, transfer...)
      referenceId: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      tableName: "wallet_balance_histories",
      timestamps: true,
      updatedAt: false,
      indexes: [
        { fields: ["userId", "createdAt"] },
        { fields: ["walletId", "createdAt"] },
        { fields: ["referenceType", "referenceId"] },
      ],
    }
  );

  return WalletBalanceHistory;
};
