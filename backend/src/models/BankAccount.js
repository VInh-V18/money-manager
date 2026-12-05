import { DataTypes } from "sequelize";

/** Tai khoan nhan tien cua nguoi dung (tao ma VietQR de ban be chuyen tra / chia tien) */
export default (sequelize) =>
  sequelize.define(
    "BankAccount",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      bankBin: { type: DataTypes.STRING(6), allowNull: false },
      accountNumber: { type: DataTypes.STRING(19), allowNull: false },
      // ten chu tai khoan (in hoa khong dau) - chi de hien thi, VietQR khong can
      accountName: { type: DataTypes.STRING(100), allowNull: true },
      isDefault: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    },
    { tableName: "bank_accounts", timestamps: true, indexes: [{ fields: ["userId"] }] }
  );
