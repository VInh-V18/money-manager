/**
 * Migration 005: tang cuong bao mat - dem so lan nhap OTP sai, xoay vong refresh token (previousToken, rotatedAt),
 * chong dung lai ma TOTP (twoFactorLastStep), rollover ngan sach khong cong don, trang thai FAILED_2FA
 * trong lich su dang nhap; vo hieu moi OTP cu (truoc day luu ban ro).
 */

import { DataTypes } from "sequelize";

const ensureColumn = async (qi, table, column, spec) => {
  let desc;
  try {
    desc = await qi.describeTable(table);
  } catch {
    return; // bang chua ton tai -> sequelize.sync() se tao day du
  }
  if (!desc[column]) await qi.addColumn(table, column, spec);
};

export const up = async ({ context: qi }) => {
  await ensureColumn(qi, "otps", "attempts", { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 });
  await ensureColumn(qi, "refresh_tokens", "previousToken", { type: DataTypes.STRING(128), allowNull: true });
  await ensureColumn(qi, "refresh_tokens", "rotatedAt", { type: DataTypes.DATE, allowNull: true });
  await ensureColumn(qi, "users", "twoFactorLastStep", { type: DataTypes.BIGINT, allowNull: true });
  await ensureColumn(qi, "budgets", "rolloverAppliedFor", { type: DataTypes.DATEONLY, allowNull: true });
  const lh = await qi.describeTable("login_history").catch(() => null);
  if (lh?.status && !String(lh.status.type).includes("FAILED_2FA")) {
    await qi.changeColumn("login_history", "status", {
      type: DataTypes.ENUM("SUCCESS", "FAILED_PASSWORD", "FAILED_USER", "LOCKED", "FAILED_2FA", "OAUTH_SUCCESS", "OAUTH_FAILED"),
      allowNull: false,
    });
  }
  // OTP/reset token cu luu ban ro -> vo hieu het (nguoi dung xin ma moi)
  await qi.sequelize.query("UPDATE otps SET used = 1 WHERE used = 0").catch(() => {});
};

export const down = async ({ context: qi }) => {
  await qi.removeColumn("otps", "attempts").catch(() => {});
  await qi.removeColumn("refresh_tokens", "previousToken").catch(() => {});
  await qi.removeColumn("refresh_tokens", "rotatedAt").catch(() => {});
  await qi.removeColumn("users", "twoFactorLastStep").catch(() => {});
  await qi.removeColumn("budgets", "rolloverAppliedFor").catch(() => {});
};
