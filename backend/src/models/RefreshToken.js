/**
 * Bang refresh_tokens: moi dong = 1 phien dang nhap tren 1 thiet bi (Cai dat -> Thiet bi).
 * Refresh token xoay vong moi lan dung; dang xuat / doi mat khau thi revoked = true.
 */

import { DataTypes } from "sequelize";

export default (sequelize) => {
  const RefreshToken = sequelize.define(
    "RefreshToken",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      // SHA-256 cua refresh token (khong luu token goc). Token cu (truoc 005) la ban ro.
      token: { type: DataTypes.STRING(500), allowNull: false, unique: true },
      // token lien truoc (da hash) - chap nhan trong thoi gian an han sau khi xoay vong
      previousToken: { type: DataTypes.STRING(128), allowNull: true },
      rotatedAt: { type: DataTypes.DATE, allowNull: true },
      // de revoke khi logout het thiet bi
      revoked: { type: DataTypes.BOOLEAN, defaultValue: false },
      revokedAt: { type: DataTypes.DATE, allowNull: true },
      userAgent: { type: DataTypes.STRING(500), allowNull: true },
      ipAddress: { type: DataTypes.STRING(45), allowNull: true },
      deviceName: { type: DataTypes.STRING(120), allowNull: true },
      browser: { type: DataTypes.STRING(80), allowNull: true },
      os: { type: DataTypes.STRING(80), allowNull: true },
      lastActiveAt: { type: DataTypes.DATE, allowNull: true },  // lan cuoi phien nay goi refresh
      expiresAt: { type: DataTypes.DATE, allowNull: false },  // het han phien (mac dinh 7 ngay ke tu lan dang nhap)
    },
    {
      tableName: "refresh_tokens",
      timestamps: true,
      indexes: [
        { fields: ["userId"] },
        { fields: ["token"] },
        { fields: ["userId", "revoked"] },
        { name: "idx_refresh_user_active", fields: ["userId", "revoked", "expiresAt"] },
      ],
    }
  );

  return RefreshToken;
};
