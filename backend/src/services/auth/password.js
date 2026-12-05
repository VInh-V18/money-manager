/** Mat khau: kiem tra do manh, dat lai bang reset token (sau OTP), doi mat khau (thu hoi phien khac) */
import { activeSessionIds, kickSessions } from "../sessionGuard.js";
import { Op } from "sequelize";
import { Otp, RefreshToken, sequelize, User } from "../../models/index.js";
import { comparePassword, hashPassword } from "../../utils/bcrypt.js";
import { badRequest, notFoundError } from "../../utils/errors.js";
import { hashToken } from "../../utils/tokenHash.js";

/**
 * Mat khau du manh: >= 8 ky tu, co chu hoa, chu thuong, so, ky tu dac biet; khong nam trong danh sach
 * mat khau pho bien; khong chua phan ten email / username.
 */
export const assertStrongPassword = (password, { email, username } = {}) => {
  const value = String(password || "");
  const normalized = value.toLowerCase();
  const weakPasswords = new Set([
    "password",
    "password123",
    "12345678",
    "123456789",
    "qwerty123",
    "admin123",
    "demo1234",
  ]);

  if (value.length < 8) {
    throw badRequest("Mật khẩu phải có tối thiểu 8 ký tự");
  }
  if (!/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/\d/.test(value) || !/[^A-Za-z0-9]/.test(value)) {
    throw badRequest("Mật khẩu phải có chữ hoa, chữ thường, số và ký tự đặc biệt");
  }
  if (weakPasswords.has(normalized)) {
    throw badRequest("Mật khẩu quá yếu, vui lòng chọn mật khẩu khó đoán hơn");
  }
  const emailName = email ? String(email).split("@")[0].toLowerCase() : "";
  const usernameValue = username ? String(username).toLowerCase() : "";
  if ((emailName && normalized.includes(emailName)) || (usernameValue && normalized.includes(usernameValue))) {
    throw badRequest("Mật khẩu không được chứa email hoặc username");
  }
};

/**
 * Dat lai mat khau bang reset token (nhan sau khi nhap dung OTP): doi mat khau, danh dau token da dung,
 * mo khoa tai khoan va dang xuat moi thiet bi.
 */
export const resetPasswordService = async ({ email, resetToken, newPassword }) => {
  const user = await User.findOne({ where: { email } });
  if (!user) throw badRequest("Reset token không hợp lệ hoặc đã hết hạn");

  const tokenRow = await Otp.findOne({
    where: {
      userId: user.id,
      purpose: "reset_password",
      code: hashToken(resetToken),
      used: false,
      expiresAt: { [Op.gt]: new Date() },
    },
    order: [["createdAt", "DESC"]],
  });
  if (!tokenRow) throw badRequest("Reset token không hợp lệ hoặc đã hết hạn");

  assertStrongPassword(newPassword, { email: user.email, username: user.username });
  const reused = await comparePassword(newPassword, user.hashedPassword);
  if (reused) throw badRequest("Mật khẩu mới không được trùng mật khẩu cũ");

  const sids = await activeSessionIds(user.id);
  await sequelize.transaction(async (dbTx) => {
    const [affected] = await Otp.update(
      { used: true },
      { where: { id: tokenRow.id, used: false }, transaction: dbTx }
    );
    if (affected !== 1) throw badRequest("Reset token không hợp lệ hoặc đã hết hạn");
    await user.update(
      {
        hashedPassword: await hashPassword(newPassword),
        failedLoginCount: 0,
        lockedUntil: null,
        passwordChangedAt: new Date(),
        // dat lai mat khau qua email = da chung minh so huu email
        isVerified: true,
      },
      { transaction: dbTx }
    );
    // logout het thiet bi cu
    await RefreshToken.update(
      { revoked: true, revokedAt: new Date() },
      { where: { userId: user.id, revoked: false }, transaction: dbTx }
    );
  });
  await kickSessions(user.id, sids, "password_reset");
  return { reset: true };
};

/** Doi mat khau khi dang dang nhap: can mat khau hien tai; xong thi dang xuat moi thiet bi (ke ca thiet bi nay). */
export const changePasswordService = async (userId, { currentPassword, newPassword }) => {
  const user = await User.findByPk(userId);
  if (!user) throw notFoundError("User không tồn tại");

  const ok = await comparePassword(currentPassword, user.hashedPassword);
  if (!ok) throw badRequest("Mật khẩu hiện tại không đúng");
  assertStrongPassword(newPassword, { email: user.email, username: user.username });

  const reused = await comparePassword(newPassword, user.hashedPassword);
  if (reused) throw badRequest("Mật khẩu mới không được trùng mật khẩu cũ");

  const sids = await activeSessionIds(userId);
  await sequelize.transaction(async (dbTx) => {
    await user.update(
      {
        hashedPassword: await hashPassword(newPassword),
        failedLoginCount: 0,
        lockedUntil: null,
        passwordChangedAt: new Date(),
      },
      { transaction: dbTx }
    );
    // dang xuat MOI thiet bi, ke ca thiet bi dang dung (frontend chuyen ve trang dang nhap)
    await RefreshToken.update(
      { revoked: true, revokedAt: new Date() },
      { where: { userId, revoked: false }, transaction: dbTx }
    );
  });
  await kickSessions(userId, sids, "password_changed");
};
