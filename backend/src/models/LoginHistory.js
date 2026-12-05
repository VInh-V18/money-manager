/**
 * Bang login_history: moi lan dang nhap thanh cong / that bai (mat khau, 2FA, OAuth, passkey), kem IP va thiet bi.
 * userId co the null (dang nhap bang email khong ton tai). Hien o Cai dat -> Lich su dang nhap.
 */

import { DataTypes } from "sequelize";

export default (sequelize) => {
  const LoginHistory = sequelize.define(
    "LoginHistory",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: true },
      email: { type: DataTypes.STRING(150), allowNull: true },  // ten dang nhap / email da go (ke ca khi sai)
      status: {
        type: DataTypes.ENUM(
          "SUCCESS",
          "FAILED_PASSWORD",
          "FAILED_USER",
          "LOCKED",
          "FAILED_2FA",
          "OAUTH_SUCCESS",
          "OAUTH_FAILED",
          "PASSKEY_SUCCESS",
          "PASSKEY_FAILED"
        ),
        allowNull: false,
      },
      reason: { type: DataTypes.STRING(255), allowNull: true },  // ly do that bai (neu co)
      ipAddress: { type: DataTypes.STRING(45), allowNull: true },
      userAgent: { type: DataTypes.STRING(500), allowNull: true },
      deviceName: { type: DataTypes.STRING(120), allowNull: true },
      browser: { type: DataTypes.STRING(80), allowNull: true },
      os: { type: DataTypes.STRING(80), allowNull: true },
    },
    {
      tableName: "login_history",
      timestamps: true,
      updatedAt: false,
      indexes: [
        { fields: ["userId"] },
        { fields: ["email"] },
        { fields: ["status"] },
        { fields: ["createdAt"] },
        { name: "idx_login_history_user_created", fields: ["userId", "createdAt"] },
      ],
    }
  );

  return LoginHistory;
};
