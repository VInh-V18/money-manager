/**
 * Bang wallets: vi / tai khoan chua tien (tien mat, ngan hang, vi dien tu, the tin dung...).
 * balance luon bang initialBalance + tong bien dong; moi thay doi so du di qua transactionService (khoa ve, ghi lich su).
 * Xoa mem (paranoid): ban ghi con lai voi deletedAt de giao dich cu van tham chieu duoc.
 */

import { DataTypes } from "sequelize";

export default (sequelize) => {
  const Wallet = sequelize.define(
    "Wallet",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      name: { type: DataTypes.STRING(100), allowNull: false },
      type: {
        type: DataTypes.ENUM(
          "cash",
          "bank",
          "ewallet",
          "credit",
          "saving",
          "investment",
          "debt",
          "other"
        ),
        defaultValue: "cash",
        allowNull: false,
      },
      creditLimit: { type: DataTypes.DECIMAL(18, 2), allowNull: true, defaultValue: null },  // the tin dung: han muc
      statementDay: { type: DataTypes.INTEGER, allowNull: true, defaultValue: null },  // the tin dung: ngay chot sao ke trong thang
      paymentDueDay: { type: DataTypes.INTEGER, allowNull: true, defaultValue: null },  // the tin dung: han thanh toan trong thang
      // so du hien tai (cap nhat real-time khi co giao dich)
      balance: {
        type: DataTypes.DECIMAL(18, 2),
        allowNull: false,
        defaultValue: 0,
      },
      // So du luc tao vi (moc de doi chieu: balance = initialBalance + thu - chi +/- chuyen)
      initialBalance: {
        type: DataTypes.DECIMAL(18, 2),
        allowNull: false,
        defaultValue: 0,
      },
      currency: { type: DataTypes.STRING(10), defaultValue: "VND" },  // loai tien cua vi (ISO 4217)
      color: { type: DataTypes.STRING(20), defaultValue: "#3B82F6" },
      icon: { type: DataTypes.STRING(50), defaultValue: "wallet" },
      note: { type: DataTypes.STRING(500), allowNull: true },
      isActive: { type: DataTypes.BOOLEAN, defaultValue: true },  // false = vi da dong: an khoi chon nhanh, khong tinh tong
      lowBalanceThreshold: { type: DataTypes.DECIMAL(18, 2), allowNull: true },  // so du duoi muc nay thi bao "sap het tien"
      lowBalanceLastNotifiedAt: { type: DataTypes.DATEONLY, allowNull: true },  // ngay da bao gan nhat (moi ngay bao toi da 1 lan)
      // de loai khoi tong so du nhung khong xoa
      excludeFromTotal: { type: DataTypes.BOOLEAN, defaultValue: false },
      // ngay doi soat so du gan nhat (so voi sao ke / tien mat thuc te)
      lastReconciledAt: { type: DataTypes.DATEONLY, allowNull: true },
    },
    {
      tableName: "wallets",
      timestamps: true,
      paranoid: true, // soft delete -> tao deletedAt
      indexes: [{ fields: ["userId"] }, { fields: ["userId", "isActive"] }],
    }
  );

  return Wallet;
};
