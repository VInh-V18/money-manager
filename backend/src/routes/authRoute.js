/**
 * Route /api/auth: dang ky, dang nhap (mat khau, OAuth, passkey, 2FA), OTP email, quen mat khau,
 * ho so, phien dang nhap / thiet bi, nhat ky. Cac route cong khai dat TRUOC `router.use(protectedRoute)`.
 */

import express from "express";
import * as ctrl from "../controllers/authController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { MINUTE, createRateLimiter } from "../middlewares/rateLimiters.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { uploadImage } from "../middlewares/uploadMiddleware.js";
import {
  signUpSchema,
  signInSchema,
  verifyOtpSchema,
  resendOtpSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  updateProfileSchema,
  twoFactorVerifySchema,
  twoFactorEnableSchema,
  passwordConfirmSchema,
  passkeyLoginSchema,
  passkeyRegisterSchema,
  passkeyRenameSchema,
} from "../validations/authValidation.js";

const router = express.Router();

// rate limit cho cac route nhay cam
const authLimiter = createRateLimiter({
  name: "auth",
  windowMs: 15 * MINUTE,
  limit: 30,
  message: "Quá nhiều lần thử, hãy chờ 15 phút",
});

// ===== Public =====
// Dang ky tai khoan
router.post("/signup", authLimiter, validate(signUpSchema), ctrl.signUp);
// Dang nhap (tra buoc 2FA neu da bat)
router.post("/signin", authLimiter, validate(signInSchema), ctrl.signIn);
// Bat dau dang nhap OAuth
router.get("/oauth/:provider", authLimiter, ctrl.oauthStart);
// Callback OAuth
router.get("/oauth/:provider/callback", authLimiter, ctrl.oauthCallback);
// Exchange one-time OAuth code for tokens (keeps access token out of URL)
// Doi ma OAuth mot lan lay phien dang nhap
router.post("/oauth/exchange", authLimiter, ctrl.exchangeOAuthCode);
// Dang xuat phien hien tai
router.post("/signout", ctrl.signOut);
// Dang nhap bang passkey (khong mat khau, khong can ten dang nhap)
// Bat dau dang nhap bang passkey (challenge)
router.post("/passkeys/login/options", authLimiter, ctrl.passkeyLoginOptions);
// Hoan tat dang nhap bang passkey
router.post("/passkeys/login/verify", authLimiter, validate(passkeyLoginSchema), ctrl.passkeyLoginVerify);
// Lam moi access token bang refresh cookie
router.post("/refresh", ctrl.refreshToken);

// Xac nhan email bang OTP
router.post(
  "/verify-email",
  authLimiter,
  validate(verifyOtpSchema.omit({ purpose: true })),
  ctrl.verifyEmail
);
// Gui lai OTP xac nhan email
router.post(
  "/resend-verify-otp",
  authLimiter,
  validate(resendOtpSchema.omit({ purpose: true })),
  ctrl.resendVerifyOtp
);

// Gui OTP khoi phuc mat khau
router.post(
  "/forgot-password",
  authLimiter,
  validate(forgotPasswordSchema),
  ctrl.forgotPassword
);
// Kiem tra OTP khoi phuc mat khau
router.post(
  "/verify-reset-otp",
  authLimiter,
  validate(verifyOtpSchema.omit({ purpose: true })),
  ctrl.verifyResetOtp
);
// Dat lai mat khau
router.post(
  "/reset-password",
  authLimiter,
  validate(resetPasswordSchema),
  ctrl.resetPassword
);

// ===== 2FA signin (public - buoc 2 sau khi password hop le) =====
// Phai dat TRUOC protectedRoute: luc nay nguoi dung chua co access token.
// Xac thuc ma 2FA khi dang nhap
router.post("/2fa/verify", authLimiter, validate(twoFactorVerifySchema), ctrl.signInWith2FA);

// ===== Private =====
router.use(protectedRoute);

// ===== Passkey (da dang nhap) =====
// Danh sach passkey cua toi
router.get("/passkeys", ctrl.passkeyList);
// Bat dau them passkey
router.post("/passkeys/register/options", authLimiter, ctrl.passkeyRegisterOptions);
// Hoan tat them passkey
router.post("/passkeys/register/verify", authLimiter, validate(passkeyRegisterSchema), ctrl.passkeyRegisterVerify);
// Doi ten passkey
router.patch("/passkeys/:id", validate(passkeyRenameSchema), ctrl.passkeyRename);
// Xoa passkey
router.delete("/passkeys/:id", ctrl.passkeyDelete);

// Thong tin nguoi dung hien tai
router.get("/me", ctrl.me);
// Cap nhat ho so
router.put("/profile", validate(updateProfileSchema), ctrl.updateProfile);
// Doi mat khau
router.put(
  "/change-password",
  validate(changePasswordSchema),
  ctrl.changePassword
);
// Tai anh dai dien
router.post("/avatar", uploadImage.single("avatar"), ctrl.uploadAvatar);
// Danh sach thiet bi/phien dang nhap
router.get("/sessions", ctrl.listSessions);
// Dang xuat moi thiet bi khac
router.delete("/sessions/others", ctrl.revokeOtherSessions);
// Dang xuat mot thiet bi
router.delete("/sessions/:id", ctrl.revokeSession);
// Lich su dang nhap
router.get("/login-history", ctrl.loginHistory);
// Nhat ky hoat dong
router.get("/activity-logs", ctrl.activityLogs);

// ===== 2FA routes (protected) =====
// Tao secret + QR de bat 2FA
router.get("/2fa/setup", ctrl.setup2FA);
// Bat 2FA
router.post("/2fa/enable", validate(twoFactorEnableSchema), ctrl.enable2FAHandler);
// Tat 2FA
router.post("/2fa/disable", validate(passwordConfirmSchema), ctrl.disable2FAHandler);
// Tao lai ma du phong 2FA
router.post("/2fa/backup-codes/regenerate", validate(passwordConfirmSchema), ctrl.regenerateBackupCodesHandler);


export default router;
