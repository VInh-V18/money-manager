/**
 * Auth: API cong khai cho controller/passkey. Trien khai tach theo luong trong services/auth/:
 *   signup.js   dang ky + danh muc mac dinh
 *   otp.js      OTP xac minh email / quen mat khau
 *   password.js do manh mat khau, dat lai / doi mat khau
 *   login.js    dang nhap mat khau + 2FA, khoa tam khi sai nhieu lan
 *   oauth.js    dang nhap Google/GitHub/Facebook
 *   sessions.js phien (refresh token xoay vong), dang xuat, thu hoi
 *   history.js  lich su dang nhap / hoat dong
 */
export { recordLoginHistory, listLoginHistoryService, listActivityLogsService } from "./auth/history.js";
export { issueSession, refreshTokenService, signOutService, listSessionsService, revokeSessionService, revokeOtherSessionsService } from "./auth/sessions.js";
export { signUpService } from "./auth/signup.js";
export { verifyOtpService, resendOtpService, forgotPasswordService } from "./auth/otp.js";
export { resetPasswordService, changePasswordService } from "./auth/password.js";
export { signInService, signInWith2FAService } from "./auth/login.js";
export { getOAuthStartUrl, signInWithOAuthService } from "./auth/oauth.js";
