import { DataTypes } from "sequelize";

/**
 * Ket noi nhan bien dong so du tu dich vu trung gian (SePay / Casso) qua webhook.
 * Webhook xac thuc bang token bi mat (chi luu hash sha256); token chi hien 1 lan khi tao/doi.
 * accountMap: [{ accountNumber, walletId }] - moi tai khoan ngan hang ghi vao 1 vi;
 * walletId: vi mac dinh cho tai khoan khong co trong accountMap (null = bo qua).
 */
export const BANK_PROVIDERS = ["sepay", "casso"];

export default (sequelize) =>
  sequelize.define(
    "BankConnection",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      provider: { type: DataTypes.ENUM(...BANK_PROVIDERS), allowNull: false },
      name: { type: DataTypes.STRING(80), allowNull: false },
      tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
      tokenHint: { type: DataTypes.STRING(8), allowNull: false },
      walletId: { type: DataTypes.INTEGER, allowNull: true },
      accountMap: { type: DataTypes.JSON, allowNull: true },
      autoCategorize: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      // giao dich da nhap tay trung so tien/ngay -> lien ket thay vi ghi trung
      matchManual: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      notify: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      eventCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      lastEventAt: { type: DataTypes.DATE, allowNull: true },
      lastError: { type: DataTypes.STRING(255), allowNull: true },
    },
    { tableName: "bank_connections", timestamps: true, indexes: [{ fields: ["userId"] }] }
  );
