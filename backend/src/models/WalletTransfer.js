/**
 * Bang wallet_transfers: chuyen tien giua 2 vi cua cung nguoi (tru vi nguon, cong vi dich; khac loai tien thi
 * dung toAmount/exchangeRate). Khong tinh la thu hay chi trong bao cao. Xoa mem.
 */

import { DataTypes } from "sequelize";

export default (sequelize) => {
  const WalletTransfer = sequelize.define(
    "WalletTransfer",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      fromWalletId: { type: DataTypes.INTEGER, allowNull: false },
      toWalletId: { type: DataTypes.INTEGER, allowNull: false },

      amount: { type: DataTypes.DECIMAL(18, 2), allowNull: false },
      // vi dich khac loai tien: so tien nhan theo tien cua vi dich + ty gia ap dung
      toAmount: { type: DataTypes.DECIMAL(18, 2), allowNull: true },
      exchangeRate: { type: DataTypes.DECIMAL(24, 10), allowNull: true },
      // phi neu co (vd: chuyen lien ngan hang)
      fee: { type: DataTypes.DECIMAL(18, 2), defaultValue: 0 },
      transferDate: { type: DataTypes.DATEONLY, allowNull: false },  // ngay chuyen
      note: { type: DataTypes.STRING(500), allowNull: true },
    },
    {
      tableName: "wallet_transfers",
      timestamps: true,
      paranoid: true,
      indexes: [
        { fields: ["userId"] },
        { fields: ["userId", "transferDate"] },
        { fields: ["fromWalletId"] },
        { fields: ["toWalletId"] },
      ],
    }
  );

  return WalletTransfer;
};
