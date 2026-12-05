/**
 * Xu ly request /api/auth: dang ky, dang nhap (mat khau, OAuth, passkey, buoc 2FA), refresh token, OTP email,
 * quen / doi mat khau, ho so, phien dang nhap, 2FA, passkey. Logic nam o services/auth/*, twoFactorService, passkeyService.
 * Refresh token chi nam trong cookie httpOnly (JS cua trang khong doc duoc); access token tra trong body.
 */

import { asyncHandler } from "../utils/asyncHandler.js";
import {
  deletePasskey,
  finishPasskeyLogin,
  finishPasskeyRegistration,
  listPasskeys,
  renamePasskey,
  startPasskeyLogin,
  startPasskeyRegistration,
} from "../services/passkeyService.js";
import { ok, created } from "../utils/response.js";
import { badRequest, unauthorizedError } from "../utils/errors.js";
import {
  signUpService,
  signInService,
  signInWith2FAService,
  getOAuthStartUrl,
  signInWithOAuthService,
  signOutService,
  refreshTokenService,
  verifyOtpService,
  resendOtpService,
  forgotPasswordService,
  resetPasswordService,
  changePasswordService,
  listSessionsService,
  revokeSessionService,
  revokeOtherSessionsService,
  listLoginHistoryService,
  listActivityLogsService,
} from "../services/authService.js";
import {
  generate2FASecret,
  enable2FA,
  disable2FA,
  regenerateBackupCodes,
} from "../services/twoFactorService.js";
import crypto from "crypto";
import { createOAuthCode, consumeOAuthCode } from "../utils/oauthCodeStore.js";
import env from "../config/env.js";
import { writeActivityLog } from "../services/activityLogService.js";
import { deleteFileByUrl, saveUploadedImage } from "../services/fileService.js";
import { safeEqual } from "../utils/tokenHash.js";

/** Nhat ky thao tac bao mat tren chinh tai khoan (Cai dat -> Hoat dong) */
const logAccountAction = (req, action, payload = {}) =>
  writeActivityLog({ userId: req.user.id, action, entityType: "user", entityId: req.user.id, payload, ipAddress: req.ip });

// Cookie refreshToken: httpOnly; production cung ten mien khac (Vercel -> Render) nen can SameSite=None + Secure
const COOKIE_OPTS = {
  httpOnly: true,
  sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
  secure: process.env.NODE_ENV === "production",
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 ngay
  path: "/",
};

// Cookie giu nonce chong gia mao luong OAuth (login CSRF), song 10 phut, chi gui toi /api/auth/oauth
const OAUTH_STATE_COOKIE = "oauth_state";
const OAUTH_STATE_COOKIE_OPTS = {
  httpOnly: true,
  // callback la dieu huong top-level tu nha cung cap -> Lax van gui cookie
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  maxAge: 10 * 60 * 1000,
  path: "/api/auth/oauth",
};

/** Bo dau "/" thua o cuoi URL de ghep duong dan khong bi "//" */
const trimTrailingSlash = (value = "") => value.replace(/\/+$/, "");

/** Chi cho phep duong dan noi bo ("/x"), chan "//evil.com" va URL tuyet doi */
const safeRedirectPath = (value) =>
  typeof value === "string" && /^\/(?!\/)[^\s\\]*$/.test(value) ? value.slice(0, 200) : "/";

/** POST /api/auth/signup: Dang ky tai khoan */
export const signUp = asyncHandler(async (req, res) => {
  const { verificationRequired } = await signUpService(req.body);
  return created(
    res,
    { email: req.body.email, verificationRequired },
    verificationRequired
      ? "Đăng ký thành công. Hãy nhập mã OTP đã gửi tới email để kích hoạt tài khoản."
      : "Đăng ký thành công. Bạn có thể đăng nhập ngay."
  );
});

/** POST /api/auth/signin: Dang nhap (tra buoc 2FA neu da bat) */
export const signIn = asyncHandler(async (req, res) => {
  const result = await signInService({
    identifier: req.body.identifier,
    password: req.body.password,
    userAgent: req.headers["user-agent"],
    ipAddress: req.ip,
  });

  // Buoc 2: can ma 2FA -> chua tao phien, chua set cookie
  if (result.requires2FA) {
    return ok(
      res,
      { requires2FA: true, twoFactorToken: result.twoFactorToken },
      "Nhập mã xác thực 2 bước để hoàn tất đăng nhập"
    );
  }

  // Dang nhap xong: refresh token vao cookie, access token + thong tin nguoi dung tra trong body
  res.cookie("refreshToken", result.refreshToken, COOKIE_OPTS);
  return ok(res, { user: result.user, accessToken: result.accessToken }, "Đăng nhập thành công");
});

/** URL nha cung cap OAuth goi lai sau khi nguoi dung dong y (phai trung URL da dang ky voi Google / GitHub / Facebook) */
const getOAuthRedirectUri = (req, provider) =>
  `${trimTrailingSlash(env.API_PUBLIC_URL || `${req.protocol}://${req.get("host")}`)}/api/auth/oauth/${provider}/callback`;

/** Loi OAuth: quay ve trang /oauth/callback cua frontend kem thong bao loi */
const redirectOAuthError = (res, message) => {
  const params = new URLSearchParams({ error: message });
  return res.redirect(`${trimTrailingSlash(env.CLIENT_URL)}/oauth/callback?${params.toString()}`);
};

/** GET /api/auth/oauth/:provider: Bat dau dang nhap OAuth */
export const oauthStart = asyncHandler(async (req, res) => {
  const provider = req.params.provider;
  const from = safeRedirectPath(req.query.from);
  // state = nonce ngau nhien + from; nonce dong thoi luu vao cookie httpOnly.
  // Callback chi chap nhan khi state khop cookie -> chong login CSRF.
  const nonce = crypto.randomBytes(24).toString("hex");
  const state = Buffer.from(JSON.stringify({ nonce, provider, from })).toString("base64url");
  res.cookie(OAUTH_STATE_COOKIE, nonce, OAUTH_STATE_COOKIE_OPTS);

  let url;
  try {
    url = getOAuthStartUrl({
      provider,
      redirectUri: getOAuthRedirectUri(req, provider),
      state,
    });
  } catch (error) {
    return redirectOAuthError(res, error?.message || "OAuth chua duoc cau hinh");
  }

  return res.redirect(url);
});

/** GET /api/auth/oauth/:provider/callback: Callback OAuth */
export const oauthCallback = asyncHandler(async (req, res) => {
  const provider = req.params.provider;

  if (req.query.error) {
    return redirectOAuthError(
      res,
      String(req.query.error_description || req.query.error)
    );
  }

  if (!req.query.code) {
    return redirectOAuthError(res, "Không nhận được mã xác thực OAuth");
  }

  // Giai ma state va so nonce voi cookie: khac nhau = luong OAuth khong do trang nay khoi dong -> tu choi
  let stateData = null;
  try {
    stateData = JSON.parse(Buffer.from(String(req.query.state || ""), "base64url").toString());
  } catch {
    stateData = null;
  }
  const cookieNonce = req.cookies?.[OAUTH_STATE_COOKIE];
  res.clearCookie(OAUTH_STATE_COOKIE, { path: OAUTH_STATE_COOKIE_OPTS.path });
  if (
    !stateData ||
    typeof stateData.nonce !== "string" ||
    !cookieNonce ||
    !safeEqual(stateData.nonce, cookieNonce) ||
    stateData.provider !== provider
  ) {
    return redirectOAuthError(res, "Phiên đăng nhập OAuth không hợp lệ hoặc đã hết hạn, hãy thử lại");
  }
  const from = safeRedirectPath(stateData.from);

  try {
    const result = await signInWithOAuthService({
      provider,
      code: String(req.query.code),
      redirectUri: getOAuthRedirectUri(req, provider),
      userAgent: req.headers["user-agent"],
      ipAddress: req.ip,
    });

    // Store tokens server-side, redirect with a short-lived opaque code.
    // This keeps the access token out of the browser URL (OWASP A07).
    const oauthCode = await createOAuthCode(
      result.requires2FA
        ? { requires2FA: true, twoFactorToken: result.twoFactorToken }
        : { accessToken: result.accessToken, refreshToken: result.refreshToken }
    );
    const params = new URLSearchParams({ code: oauthCode });
    if (from && from !== "/") params.set("from", from);
    return res.redirect(`${trimTrailingSlash(env.CLIENT_URL)}/oauth/callback?${params.toString()}`);
  } catch (error) {
    return redirectOAuthError(
      res,
      error?.message || "Đăng nhập bằng OAuth không thành công"
    );
  }
});

/**
 * POST /api/auth/oauth/exchange: Doi ma OAuth mot lan lay phien dang nhap
 * Đổi OAuth one-time code lấy access token + set refresh token cookie.
 * Code chỉ dùng được 1 lần, hết hạn sau 60 giây.
 */
export const exchangeOAuthCode = asyncHandler(async (req, res) => {
  const { code } = req.body;
  if (!code) throw badRequest("Thiếu code");

  const tokens = await consumeOAuthCode(code);
  if (!tokens) throw badRequest("Code không hợp lệ hoặc đã hết hạn");

  if (tokens.requires2FA) {
    return ok(res, { requires2FA: true, twoFactorToken: tokens.twoFactorToken }, "Nhập mã xác thực 2 bước");
  }
  res.cookie("refreshToken", tokens.refreshToken, COOKIE_OPTS);
  return ok(res, { accessToken: tokens.accessToken }, "Đăng nhập OAuth thành công");
});

/** POST /api/auth/signout: Dang xuat phien hien tai */
export const signOut = asyncHandler(async (req, res) => {
  const token = req.cookies?.refreshToken;
  await signOutService(token);
  res.clearCookie("refreshToken", { path: "/" });
  return ok(res, null, "Đăng xuất thành công");
});

/** POST /api/auth/refresh: Lam moi access token bang refresh cookie */
export const refreshToken = asyncHandler(async (req, res) => {
  const token = req.cookies?.refreshToken;
  if (!token) throw unauthorizedError("Không có refresh token");
  let result;
  try {
    result = await refreshTokenService(token);
  } catch (err) {
    res.clearCookie("refreshToken", { path: "/" });
    throw err;
  }
  if (result.refreshToken) res.cookie("refreshToken", result.refreshToken, COOKIE_OPTS);
  return ok(res, { accessToken: result.accessToken });
});

/** POST /api/auth/verify-email: Xac nhan email bang OTP */
export const verifyEmail = asyncHandler(async (req, res) => {
  await verifyOtpService({ ...req.body, purpose: "verify_email" });
  return ok(res, null, "Xác thực email thành công");
});

/** POST /api/auth/resend-verify-otp: Gui lai OTP xac nhan email */
export const resendVerifyOtp = asyncHandler(async (req, res) => {
  await resendOtpService({ email: req.body.email, purpose: "verify_email" });
  return ok(res, null, "Nếu email cần xác thực, mã OTP mới đã được gửi");
});

/** POST /api/auth/forgot-password: Gui OTP khoi phuc mat khau */
export const forgotPassword = asyncHandler(async (req, res) => {
  const data = await forgotPasswordService(req.body);
  return ok(
    res,
    data,
    "Nếu email tồn tại, OTP đã được gửi. Vui lòng kiểm tra hộp thư."
  );
});

/** POST /api/auth/verify-reset-otp: Kiem tra OTP khoi phuc mat khau */
export const verifyResetOtp = asyncHandler(async (req, res) => {
  const { resetToken } = await verifyOtpService({
    ...req.body,
    purpose: "reset_password",
  });
  return ok(res, { resetToken }, "OTP hợp lệ. Hãy đặt lại mật khẩu.");
});

/** POST /api/auth/reset-password: Dat lai mat khau */
export const resetPassword = asyncHandler(async (req, res) => {
  await resetPasswordService(req.body);
  return ok(res, null, "Đặt lại mật khẩu thành công. Hãy đăng nhập lại.");
});

// ===== Profile (private) =====
/** GET /api/auth/me: Thong tin nguoi dung hien tai */
export const me = asyncHandler(async (req, res) => {
  return ok(res, { user: req.user });
});

/** PUT /api/auth/profile: Cap nhat ho so */
export const updateProfile = asyncHandler(async (req, res) => {
  // Explicit field whitelist — never trust req.body shape even after Zod validation
  const { displayName, bio, phone, defaultCurrency, timezone } = req.body;
  await req.user.update({ displayName, bio, phone, defaultCurrency, timezone });
  const safe = req.user.toJSON();
  delete safe.hashedPassword;
  return ok(res, { user: safe }, "Cập nhật hồ sơ thành công");
});

/** PUT /api/auth/change-password: Doi mat khau */
export const changePassword = asyncHandler(async (req, res) => {
  await changePasswordService(req.user.id, req.body);
  await logAccountAction(req, "change_password", { allSessionsRevoked: true });
  return ok(res, null, "Đổi mật khẩu thành công. Hãy đăng nhập lại.");
});

/** POST /api/auth/avatar: Tai anh dai dien */
export const uploadAvatar = asyncHandler(async (req, res) => {
  if (!req.file) throw badRequest("Không có file upload");
  const previous = req.user.avatarUrl;
  const { id, url } = await saveUploadedImage(req.user.id, "avatar", req.file);
  await req.user.update({ avatarUrl: url, avatarId: id });
  if (previous && previous !== url) await deleteFileByUrl(req.user.id, previous);
  return ok(res, { avatarUrl: url }, "Cập nhật avatar thành công");
});

/** GET /api/auth/sessions: Danh sach thiet bi/phien dang nhap */
export const listSessions = asyncHandler(async (req, res) => {
  const sessions = await listSessionsService(req.user.id, req.cookies?.refreshToken);
  return ok(res, { items: sessions });
});

/** DELETE /api/auth/sessions/:id: Dang xuat mot thiet bi */
export const revokeSession = asyncHandler(async (req, res) => {
  const { revokedCurrent } = await revokeSessionService(
    req.user.id,
    Number(req.params.id),
    req.cookies?.refreshToken
  );
  if (revokedCurrent) {
    res.clearCookie("refreshToken", { path: "/" });
  }
  return ok(res, { revokedCurrent }, "Đã đăng xuất phiên");
});

/** DELETE /api/auth/sessions/others: Dang xuat moi thiet bi khac */
export const revokeOtherSessions = asyncHandler(async (req, res) => {
  const data = await revokeOtherSessionsService(req.user.id, req.cookies?.refreshToken);
  await logAccountAction(req, "revoke_other_sessions", { revokedCount: data.revokedCount });
  return ok(res, data, "Đã đăng xuất các thiết bị khác");
});

/** GET /api/auth/login-history: Lich su dang nhap */
export const loginHistory = asyncHandler(async (req, res) => {
  const data = await listLoginHistoryService(req.user.id, req.query);
  return ok(res, data);
});

/** GET /api/auth/activity-logs: Nhat ky hoat dong */
export const activityLogs = asyncHandler(async (req, res) => {
  const data = await listActivityLogsService(req.user.id, req.query);
  return ok(res, data);
});

// ===== 2FA (Two-Factor Authentication) =====

/** GET /api/auth/2fa/setup: Tao secret + QR de bat 2FA */
export const setup2FA = asyncHandler(async (req, res) => {
  const data = await generate2FASecret(req.user.id);
  return ok(res, data, "Quét QR code bằng Google Authenticator rồi xác nhận bằng /2fa/enable");
});

/** POST /api/auth/2fa/enable: Bat 2FA */
export const enable2FAHandler = asyncHandler(async (req, res) => {
  const { token } = req.body;
  const data = await enable2FA(req.user.id, token);
  await logAccountAction(req, "enable_2fa");
  return ok(
    res,
    data,
    "Bật 2FA thành công. Hãy lưu backup codes để phòng trường hợp mất điện thoại"
  );
});

/** POST /api/auth/2fa/disable: Tat 2FA */
export const disable2FAHandler = asyncHandler(async (req, res) => {
  const { password } = req.body;
  const data = await disable2FA(req.user.id, password);
  await logAccountAction(req, "disable_2fa");
  return ok(res, data, "Đã tắt 2FA");
});

/** POST /api/auth/2fa/backup-codes/regenerate: Tao lai ma du phong 2FA */
export const regenerateBackupCodesHandler = asyncHandler(async (req, res) => {
  const { password } = req.body;
  const data = await regenerateBackupCodes(req.user.id, password);
  await logAccountAction(req, "regenerate_backup_codes");
  return ok(res, data, "Tạo lại backup codes thành công. Backup codes cũ đã bị huỷ");
});

/** POST /api/auth/2fa/verify: Xac thuc ma 2FA khi dang nhap */
export const signInWith2FA = asyncHandler(async (req, res) => {
  const { twoFactorToken, token, useBackup } = req.body;
  const { user, accessToken, refreshToken } = await signInWith2FAService({
    twoFactorToken,
    token,
    useBackup: Boolean(useBackup),
    userAgent: req.headers["user-agent"],
    ipAddress: req.ip,
  });
  res.cookie("refreshToken", refreshToken, COOKIE_OPTS);
  return ok(res, { user, accessToken }, "Đăng nhập 2FA thành công");
});

// ===== Passkey (WebAuthn) =====
/** POST /api/auth/passkeys/login/options: Bat dau dang nhap bang passkey (challenge) */
export const passkeyLoginOptions = asyncHandler(async (req, res) => ok(res, await startPasskeyLogin()));

/** POST /api/auth/passkeys/login/verify: Hoan tat dang nhap bang passkey */
export const passkeyLoginVerify = asyncHandler(async (req, res) => {
  const result = await finishPasskeyLogin(req.body, { userAgent: req.headers["user-agent"], ipAddress: req.ip });
  res.cookie("refreshToken", result.refreshToken, COOKIE_OPTS);
  return ok(res, { user: result.user, accessToken: result.accessToken }, "Đăng nhập bằng passkey thành công");
});

/** GET /api/auth/passkeys: Danh sach passkey cua toi */
export const passkeyList = asyncHandler(async (req, res) => ok(res, { items: await listPasskeys(req.user.id) }));

/** POST /api/auth/passkeys/register/options: Bat dau them passkey */
export const passkeyRegisterOptions = asyncHandler(async (req, res) => ok(res, await startPasskeyRegistration(req.user.id)));

/** POST /api/auth/passkeys/register/verify: Hoan tat them passkey */
export const passkeyRegisterVerify = asyncHandler(async (req, res) => {
  const passkey = await finishPasskeyRegistration(req.user.id, req.body, { ipAddress: req.ip });
  return ok(res, { passkey }, "Đã thêm passkey");
});

/** PATCH /api/auth/passkeys/:id: Doi ten passkey */
export const passkeyRename = asyncHandler(async (req, res) =>
  ok(res, { passkey: await renamePasskey(req.user.id, Number(req.params.id), req.body.name) }, "Đã đổi tên passkey")
);

/** DELETE /api/auth/passkeys/:id: Xoa passkey */
export const passkeyDelete = asyncHandler(async (req, res) =>
  ok(res, await deletePasskey(req.user.id, Number(req.params.id), { ipAddress: req.ip }), "Đã xóa passkey")
);
