/** Dang nhap bang mat khau (+ buoc 2FA), dem sai va khoa tam thoi tai khoan */
import { Op } from "sequelize";
import { User } from "../../models/index.js";
import { comparePassword } from "../../utils/bcrypt.js";
import { sign2FAChallengeToken, verify2FAChallengeToken } from "../../utils/jwt.js";
import { useBackupCode, verify2FAToken } from "../twoFactorService.js";
import { codedError, unauthorizedError } from "../../utils/errors.js";
import { issueSession } from "./sessions.js";
import { recordLoginHistory } from "./history.js";

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

/**
 * Tang so lan sai (atomic) va khoa tai khoan khi vuot nguong.
 * @returns {Promise<boolean>} true neu vua bi khoa
 */
const registerFailedAttempt = async (userId) => {
  await User.increment("failedLoginCount", { by: 1, where: { id: userId } });
  const fresh = await User.findByPk(userId, { attributes: ["id", "failedLoginCount"] });
  if (Number(fresh.failedLoginCount) >= MAX_FAILED_LOGIN_ATTEMPTS) {
    await User.update(
      { lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60 * 1000), failedLoginCount: 0 },
      { where: { id: userId } }
    );
    return true;
  }
  return false;
};

/** Tai khoan dang bi khoa tam (sai mat khau / ma 2FA qua nhieu lan) -> tu choi dang nhap */
export const assertNotLocked = (user) => {
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw unauthorizedError("Tài khoản đang bị khóa tạm thời. Vui lòng thử lại sau");
  }
};

/**
 * Dang nhap (bang email hoac username)
 */
export const signInService = async ({ identifier, password, userAgent, ipAddress }) => {
  const user = await User.findOne({
    where: {
      [Op.or]: [{ email: identifier }, { username: identifier }],
    },
  });
  if (!user) {
    await recordLoginHistory({
      email: identifier,
      status: "FAILED_USER",
      reason: "User not found",
      userAgent,
      ipAddress,
    });
    throw unauthorizedError("Sai thông tin đăng nhập");
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await recordLoginHistory({
      userId: user.id,
      email: user.email,
      status: "LOCKED",
      reason: "Account temporarily locked",
      userAgent,
      ipAddress,
    });
    throw unauthorizedError("Tài khoản đang bị khóa tạm thời. Vui lòng thử lại sau");
  }

  const ok = await comparePassword(password, user.hashedPassword);
  if (!ok) {
    const shouldLock = await registerFailedAttempt(user.id);
    await recordLoginHistory({
      userId: user.id,
      email: user.email,
      status: shouldLock ? "LOCKED" : "FAILED_PASSWORD",
      reason: shouldLock ? "Too many failed password attempts" : "Wrong password",
      userAgent,
      ipAddress,
    });
    throw unauthorizedError(
      shouldLock
        ? `Sai mật khẩu quá ${MAX_FAILED_LOGIN_ATTEMPTS} lần. Tài khoản bị khóa ${LOCK_MINUTES} phút`
        : "Sai thông tin đăng nhập"
    );
  }

  if (user.failedLoginCount || user.lockedUntil) {
    await user.update({ failedLoginCount: 0, lockedUntil: null });
  }

  if (!user.isVerified) {
    throw codedError("Email chưa được xác thực. Hãy nhập mã OTP đã gửi tới email của bạn.", 403, "EMAIL_NOT_VERIFIED", {
      email: user.email,
    });
  }

  // Neu 2FA duoc bat, tra challenge token thay vi tao phien ngay
  if (user.twoFactorEnabled) {
    const twoFactorToken = sign2FAChallengeToken(user.id);
    return { requires2FA: true, twoFactorToken };
  }

  const session = await issueSession(user, { userAgent, ipAddress });
  await recordLoginHistory({
    userId: user.id,
    email: user.email,
    status: "SUCCESS",
    userAgent,
    ipAddress,
  });
  return session;
};

/**
 * Buoc 2 dang nhap khi 2FA duoc bat
 * token: ma TOTP 6 chu so, hoac backup code
 * twoFactorToken: challenge JWT tu buoc 1
 */
export const signInWith2FAService = async ({
  twoFactorToken,
  token,
  useBackup = false,
  userAgent,
  ipAddress,
}) => {
  let payload;
  try {
    payload = verify2FAChallengeToken(twoFactorToken);
  } catch {
    throw unauthorizedError("2FA challenge token không hợp lệ hoặc đã hết hạn");
  }

  const userId = payload.id;
  const pending = await User.findByPk(userId);
  if (!pending) throw unauthorizedError("2FA challenge token không hợp lệ hoặc đã hết hạn");
  assertNotLocked(pending);

  try {
    if (useBackup) await useBackupCode(userId, token);
    else await verify2FAToken(userId, token);
  } catch (err) {
    // ma sai cung dem vao so lan sai dang nhap -> chong do ma TOTP 6 so
    const locked = await registerFailedAttempt(userId);
    await recordLoginHistory({
      userId,
      email: pending.email,
      status: locked ? "LOCKED" : "FAILED_2FA",
      reason: locked ? "Too many failed 2FA attempts" : "Wrong 2FA code",
      userAgent,
      ipAddress,
    });
    if (locked) {
      throw unauthorizedError(`Nhập sai mã quá ${MAX_FAILED_LOGIN_ATTEMPTS} lần. Tài khoản bị khóa ${LOCK_MINUTES} phút`);
    }
    throw err;
  }

  const user = await User.findByPk(userId);
  if (user.failedLoginCount) await user.update({ failedLoginCount: 0 });
  const session = await issueSession(user, { userAgent, ipAddress });
  await recordLoginHistory({
    userId: user.id,
    email: user.email,
    status: "SUCCESS",
    userAgent,
    ipAddress,
  });
  return session;
};
