/** OTP qua email (xac minh tai khoan, quen mat khau): sinh, gui lai co cooldown, xac minh co gioi han so lan */
import crypto from "crypto";
import { Op } from "sequelize";
import { Otp, User } from "../../models/index.js";
import { sendOtpEmail } from "../mailService.js";
import { badRequest, tooManyRequests } from "../../utils/errors.js";
import { hashToken, safeEqual } from "../../utils/tokenHash.js";

const OTP_TTL_MINUTES = 10;  // OTP het han sau 10 phut
const OTP_MAX_ATTEMPTS = 5;  // nhap sai 5 lan -> OTP bi huy, phai xin ma moi
const OTP_RESEND_COOLDOWN_SECONDS = 60;  // gui lai ma toi da 1 lan / phut
const RESET_TOKEN_TTL_MINUTES = 15;  // token dat lai mat khau (sau khi nhap dung OTP) song 15 phut

/** Ma 6 chu so ngau nhien (crypto.randomInt: ngau nhien an toan cho muc dich bao mat) */
const generateOtp = () =>
  String(crypto.randomInt(100000, 1000000)).padStart(6, "0");

/** Token dat lai mat khau: 32 byte ngau nhien dang hex (chi luu ban hash) */
const generateResetToken = () =>
  crypto.randomBytes(32).toString("hex");

/** Tao OTP moi (luu dang hash), huy OTP cu cung muc dich, gui email */
export const issueOtp = async (user, purpose) => {
  await Otp.update({ used: true }, { where: { userId: user.id, purpose, used: false } });
  const code = generateOtp();
  await Otp.create({
    userId: user.id,
    purpose,
    code: hashToken(code),
    expiresAt: new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000),
  });
  await sendOtpEmail({ to: user.email, code, purpose, displayName: user.displayName });
};

const INVALID_OTP = "OTP không đúng hoặc đã hết hạn";

/**
 * Xac thuc OTP cho purpose verify_email/reset_password
 *   - Chi kiem tra OTP moi nhat con hieu luc; sai qua OTP_MAX_ATTEMPTS lan -> OTP bi huy
 *   - Khong tiet lo email co ton tai hay khong
 *   - verify_email -> set user.isVerified = true
 *   - reset_password -> tra ve resetToken (15 phut)
 */
export const verifyOtpService = async ({ email, code, purpose }) => {
  const user = await User.findOne({ where: { email } });
  if (!user) throw badRequest(INVALID_OTP);

  const otp = await Otp.findOne({
    where: {
      userId: user.id,
      purpose,
      used: false,
      expiresAt: { [Op.gt]: new Date() },
      // reset token (64 hex) cung nam trong bang nay: chi lay OTP 6 so
      attempts: { [Op.lt]: OTP_MAX_ATTEMPTS },
    },
    order: [["createdAt", "DESC"]],
  });
  if (!otp) throw badRequest(INVALID_OTP);

  if (!safeEqual(otp.code, hashToken(String(code)))) {
    // tang atomic; vuot nguong -> huy luon
    await Otp.increment("attempts", { by: 1, where: { id: otp.id } });
    await Otp.update(
      { used: true },
      { where: { id: otp.id, attempts: { [Op.gte]: OTP_MAX_ATTEMPTS } } }
    );
    const left = OTP_MAX_ATTEMPTS - (otp.attempts + 1);
    throw badRequest(
      left > 0 ? `${INVALID_OTP}. Còn ${left} lần thử` : "Nhập sai quá nhiều lần, hãy yêu cầu mã OTP mới"
    );
  }

  // danh dau da dung (co dieu kien -> 2 request dong thoi chi 1 thanh cong)
  const [affected] = await Otp.update({ used: true }, { where: { id: otp.id, used: false } });
  if (affected !== 1) throw badRequest(INVALID_OTP);

  if (purpose === "verify_email") {
    await user.update({ isVerified: true });
    return { verified: true };
  }

  const resetToken = generateResetToken();
  await Otp.create({
    userId: user.id,
    purpose: "reset_password",
    code: hashToken(resetToken),
    // danh dau khong phai OTP 6 so (khong bi chon o buoc verify)
    attempts: OTP_MAX_ATTEMPTS,
    expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60 * 1000),
    used: false,
  });
  return { resetToken };
};

/** Gui lai OTP. Khong tiet lo email ton tai; co thoi gian cho giua 2 lan gui. */
export const resendOtpService = async ({ email, purpose }) => {
  const user = await User.findOne({ where: { email } });
  if (!user) return { sent: true };
  if (purpose === "verify_email" && user.isVerified) return { sent: true };

  const last = await Otp.findOne({
    where: { userId: user.id, purpose, attempts: { [Op.lt]: OTP_MAX_ATTEMPTS } },
    order: [["createdAt", "DESC"]],
  });
  if (last && Date.now() - new Date(last.createdAt).getTime() < OTP_RESEND_COOLDOWN_SECONDS * 1000) {
    throw tooManyRequests(`Vui lòng chờ ${OTP_RESEND_COOLDOWN_SECONDS} giây trước khi gửi lại mã`);
  }

  await issueOtp(user, purpose);
  return { sent: true };
};

/** Quen mat khau = gui OTP muc dich reset_password (khong cho biet email co ton tai hay khong) */
export const forgotPasswordService = async ({ email }) => resendOtpService({ email, purpose: "reset_password" });
