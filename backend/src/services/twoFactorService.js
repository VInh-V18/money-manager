/**
 * Xac thuc 2 buoc bang ung dung TOTP (Google Authenticator...): tao bi mat + ma QR, bat / tat 2FA,
 * kiem tra ma khi dang nhap (chong dung lai ma), 10 ma du phong dung 1 lan.
 */

import crypto from "crypto";
import { Op } from "sequelize";
import * as OTPAuth from "otpauth";
import qrcode from "qrcode";
import { User, TwoFactorBackupCode } from "../models/index.js";
import { hashPassword, comparePassword } from "../utils/bcrypt.js";
import { badRequest, unauthorizedError } from "../utils/errors.js";

const APP_NAME = "Money Manager";
const BACKUP_CODE_COUNT = 10;

const generateRawCode = () => crypto.randomBytes(5).toString("hex"); // 10 ky tu hex

/** Bo sinh ma TOTP chuan: 6 so, doi moi 30 giay, SHA1 (tuong thich moi ung dung xac thuc) */
const makeTOTP = (secret) =>
  new OTPAuth.TOTP({ issuer: APP_NAME, algorithm: "SHA1", digits: 6, period: 30, secret });

// Tao secret + QR code URL, chua luu vao DB (user phai verify truoc)
export const generate2FASecret = async (userId) => {
  const user = await User.findByPk(userId);
  if (!user) throw badRequest("Người dùng không tồn tại");
  if (user.twoFactorEnabled) throw badRequest("2FA đã được bật");

  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({ issuer: APP_NAME, label: user.email, algorithm: "SHA1", digits: 6, period: 30, secret });
  const otpAuthUrl = totp.toString();
  const qrCodeDataUrl = await qrcode.toDataURL(otpAuthUrl);

  await user.update({ twoFactorSecret: secret.base32 });

  return { secret: secret.base32, qrCodeDataUrl, otpAuthUrl };
};

// Xac nhan token TOTP va bat 2FA, tra ve backup codes
export const enable2FA = async (userId, token) => {
  const user = await User.findByPk(userId);
  if (!user) throw badRequest("Người dùng không tồn tại");
  if (user.twoFactorEnabled) throw badRequest("2FA đã được bật");
  if (!user.twoFactorSecret) throw badRequest("Chưa tạo 2FA secret, gọi /2fa/setup trước");

  const totp = makeTOTP(OTPAuth.Secret.fromBase32(user.twoFactorSecret));
  const delta = totp.validate({ token: String(token), window: 1 });
  if (delta === null) throw badRequest("Mã TOTP không đúng hoặc đã hết hạn");

  await user.update({ twoFactorEnabled: true });

  const backupCodes = await _generateBackupCodes(userId);
  return { backupCodes };
};

// Tat 2FA sau khi xac nhan mat khau
export const disable2FA = async (userId, password) => {
  const user = await User.findByPk(userId);
  if (!user) throw badRequest("Người dùng không tồn tại");
  if (!user.twoFactorEnabled) throw badRequest("2FA chưa được bật");

  const isPasswordValid = await comparePassword(password, user.hashedPassword);
  if (!isPasswordValid) throw badRequest("Mật khẩu không đúng");

  await user.update({ twoFactorEnabled: false, twoFactorSecret: null, twoFactorLastStep: null });
  await TwoFactorBackupCode.destroy({ where: { userId } });

  return { message: "Đã tắt 2FA thành công" };
};

// Xac nhan TOTP token khi dang nhap.
// Chong replay: moi buoc thoi gian (30s) chi dung duoc 1 lan, cap nhat co dieu kien (atomic).
export const verify2FAToken = async (userId, token) => {
  const user = await User.findByPk(userId);
  if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
    throw badRequest("2FA chưa được cấu hình");
  }

  const totp = makeTOTP(OTPAuth.Secret.fromBase32(user.twoFactorSecret));
  const delta = totp.validate({ token: String(token), window: 1 });
  if (delta === null) throw unauthorizedError("Mã TOTP không đúng hoặc đã hết hạn");

  const step = Math.floor(Date.now() / 1000 / 30) + delta;
  const [affected] = await User.update(
    { twoFactorLastStep: step },
    {
      where: {
        id: userId,
        [Op.or]: [{ twoFactorLastStep: null }, { twoFactorLastStep: { [Op.lt]: step } }],
      },
    }
  );
  if (affected !== 1) throw unauthorizedError("Mã TOTP này đã được sử dụng, hãy chờ mã mới");
  return true;
};

// Dung backup code khi mat dien thoai (moi ma dung 1 lan, ke ca khi gui dong thoi)
export const useBackupCode = async (userId, rawCode) => {
  const user = await User.findByPk(userId);
  if (!user || !user.twoFactorEnabled) throw badRequest("2FA chưa được bật");

  const codes = await TwoFactorBackupCode.findAll({
    where: { userId, usedAt: null },
  });

  const normalized = String(rawCode || "").trim().toLowerCase();
  for (const code of codes) {
    const match = await comparePassword(normalized, code.codeHash);
    if (match) {
      const [affected] = await TwoFactorBackupCode.update(
        { usedAt: new Date() },
        { where: { id: code.id, usedAt: null } }
      );
      if (affected === 1) return true;
      break;
    }
  }

  throw unauthorizedError("Backup code không đúng hoặc đã được sử dụng");
};

// Tao lai backup codes (xoa cu, tao moi)
export const regenerateBackupCodes = async (userId, password) => {
  const user = await User.findByPk(userId);
  if (!user) throw badRequest("Người dùng không tồn tại");
  if (!user.twoFactorEnabled) throw badRequest("2FA chưa được bật");

  const isPasswordValid = await comparePassword(password, user.hashedPassword);
  if (!isPasswordValid) throw badRequest("Mật khẩu không đúng");

  await TwoFactorBackupCode.destroy({ where: { userId } });
  const backupCodes = await _generateBackupCodes(userId);
  return { backupCodes };
};

// ---- internal ----
const _generateBackupCodes = async (userId) => {
  const rawCodes = Array.from({ length: BACKUP_CODE_COUNT }, generateRawCode);

  const rows = await Promise.all(
    rawCodes.map(async (code) => ({
      userId,
      codeHash: await hashPassword(code),
    }))
  );

  await TwoFactorBackupCode.bulkCreate(rows);
  return rawCodes; // chi hien 1 lan khi tao, user phai luu lai
};
