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
router.post("/signup", authLimiter, validate(signUpSchema), ctrl.signUp);
router.post("/signin", authLimiter, validate(signInSchema), ctrl.signIn);
router.get("/oauth/:provider", authLimiter, ctrl.oauthStart);
router.get("/oauth/:provider/callback", authLimiter, ctrl.oauthCallback);
// Exchange one-time OAuth code for tokens (keeps access token out of URL)
router.post("/oauth/exchange", authLimiter, ctrl.exchangeOAuthCode);
router.post("/signout", ctrl.signOut);
// Dang nhap bang passkey (khong mat khau, khong can ten dang nhap)
router.post("/passkeys/login/options", authLimiter, ctrl.passkeyLoginOptions);
router.post("/passkeys/login/verify", authLimiter, validate(passkeyLoginSchema), ctrl.passkeyLoginVerify);
router.post("/refresh", ctrl.refreshToken);

router.post(
  "/verify-email",
  authLimiter,
  validate(verifyOtpSchema.omit({ purpose: true })),
  ctrl.verifyEmail
);
router.post(
  "/resend-verify-otp",
  authLimiter,
  validate(resendOtpSchema.omit({ purpose: true })),
  ctrl.resendVerifyOtp
);

router.post(
  "/forgot-password",
  authLimiter,
  validate(forgotPasswordSchema),
  ctrl.forgotPassword
);
router.post(
  "/verify-reset-otp",
  authLimiter,
  validate(verifyOtpSchema.omit({ purpose: true })),
  ctrl.verifyResetOtp
);
router.post(
  "/reset-password",
  authLimiter,
  validate(resetPasswordSchema),
  ctrl.resetPassword
);

// ===== 2FA signin (public - buoc 2 sau khi password hop le) =====
// Phai dat TRUOC protectedRoute: luc nay nguoi dung chua co access token.
router.post("/2fa/verify", authLimiter, validate(twoFactorVerifySchema), ctrl.signInWith2FA);

// ===== Private =====
router.use(protectedRoute);

// ===== Passkey (da dang nhap) =====
router.get("/passkeys", ctrl.passkeyList);
router.post("/passkeys/register/options", authLimiter, ctrl.passkeyRegisterOptions);
router.post("/passkeys/register/verify", authLimiter, validate(passkeyRegisterSchema), ctrl.passkeyRegisterVerify);
router.patch("/passkeys/:id", validate(passkeyRenameSchema), ctrl.passkeyRename);
router.delete("/passkeys/:id", ctrl.passkeyDelete);

router.get("/me", ctrl.me);
router.put("/profile", validate(updateProfileSchema), ctrl.updateProfile);
router.put(
  "/change-password",
  validate(changePasswordSchema),
  ctrl.changePassword
);
router.post("/avatar", uploadImage.single("avatar"), ctrl.uploadAvatar);
router.get("/sessions", ctrl.listSessions);
router.delete("/sessions/others", ctrl.revokeOtherSessions);
router.delete("/sessions/:id", ctrl.revokeSession);
router.get("/login-history", ctrl.loginHistory);
router.get("/activity-logs", ctrl.activityLogs);

// ===== 2FA routes (protected) =====
router.get("/2fa/setup", ctrl.setup2FA);
router.post("/2fa/enable", validate(twoFactorEnableSchema), ctrl.enable2FAHandler);
router.post("/2fa/disable", validate(passwordConfirmSchema), ctrl.disable2FAHandler);
router.post("/2fa/backup-codes/regenerate", validate(passwordConfirmSchema), ctrl.regenerateBackupCodesHandler);


export default router;
