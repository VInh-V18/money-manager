/**
 * Bang otps: ma OTP gui qua email (xac thuc email, quen mat khau) va reset token sau khi nhap dung OTP.
 * `code` luon la ban bam SHA-256, khong luu ma goc.
 */

import { DataTypes } from "sequelize";

export default (sequelize) => {
  const Otp = sequelize.define(
    "Otp",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      // verify_email | reset_password
      purpose: {
        type: DataTypes.ENUM("verify_email", "reset_password"),
        allowNull: false,
      },
      code: { type: DataTypes.STRING(128), allowNull: false },
      expiresAt: { type: DataTypes.DATE, allowNull: false },  // het han sau vai phut
      used: { type: DataTypes.BOOLEAN, defaultValue: false },  // da dung -> khong dung lai duoc
      // so lan nhap sai -> vuot nguong thi OTP bi vo hieu
      attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    {
      tableName: "otps",
      timestamps: true,
      indexes: [{ fields: ["userId", "purpose"] }],
    }
  );

  return Otp;
};
