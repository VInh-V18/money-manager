/**
 * Goi API /api/auth: dang ky, dang nhap (mat khau / 2FA / OAuth / passkey), OTP, mat khau, ho so, phien dang nhap.
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";
import { API_BASE_URL } from "@/lib/env";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/browser";
import type { ActivityLog, AuthSession, LoginHistory, PaginatedResult, PasskeyInfo, User } from "@/types";

export type OAuthProvider = "google" | "facebook" | "github";

/** Dang nhap: thanh cong ngay, hoac tai khoan bat 2FA -> can buoc nhap ma (twoFactorToken) */
export type SignInResult =
  | { user: User; accessToken: string; requires2FA?: undefined }
  | { requires2FA: true; twoFactorToken: string; user?: undefined; accessToken?: undefined };

export const authService = {
  // POST /api/auth/signup: Dang ky tai khoan
  signUp: (data: { username: string; email: string; password: string; displayName: string }) =>
    api.post("/auth/signup", data).then((r) => r.data.data as { email: string; verificationRequired: boolean }),

  // POST /api/auth/signin: Dang nhap (tra buoc 2FA neu da bat)
  signIn: (identifier: string, password: string) =>
    api.post("/auth/signin", { identifier, password }).then((r) => r.data.data as SignInResult),

  // POST /api/auth/signout: Dang xuat phien hien tai
  signOut: () => api.post("/auth/signout").then((r) => r.data),

  // POST /api/auth/refresh: Lam moi access token bang refresh cookie
  refresh: () => api.post("/auth/refresh").then((r) => r.data.data as { accessToken: string }),

  // GET /api/auth/me: Thong tin nguoi dung hien tai
  oauthUrl: (provider: OAuthProvider) => `${API_BASE_URL}/auth/oauth/${provider}`,

  // GET /api/auth/me: Thong tin nguoi dung hien tai
  fetchMe: () => api.get("/auth/me").then((r) => r.data.data.user as User),

  // POST /api/auth/verify-email: Xac nhan email bang OTP
  verifyEmail: (email: string, code: string) =>
    api.post("/auth/verify-email", { email, code }).then((r) => r.data),

  // POST /api/auth/resend-verify-otp: Gui lai OTP xac nhan email
  resendVerifyOtp: (email: string) =>
    api.post("/auth/resend-verify-otp", { email }).then((r) => r.data),

  // POST /api/auth/forgot-password: Gui OTP khoi phuc mat khau
  forgotPassword: (email: string) =>
    api.post("/auth/forgot-password", { email }).then((r) => r.data as {
      success: boolean;
      message: string;
      data?: { sent?: boolean };
    }),

  // POST /api/auth/verify-reset-otp: Kiem tra OTP khoi phuc mat khau
  verifyResetOtp: (email: string, code: string) =>
    api.post("/auth/verify-reset-otp", { email, code }).then((r) => r.data.data as { resetToken: string }),

  // POST /api/auth/reset-password: Dat lai mat khau
  resetPassword: (data: { email: string; resetToken: string; newPassword: string }) =>
    api.post("/auth/reset-password", data).then((r) => r.data),

  // PUT /api/auth/profile: Cap nhat ho so
  updateProfile: (data: Partial<Pick<User, "displayName" | "bio" | "phone" | "defaultCurrency" | "timezone">>) =>
    api.put("/auth/profile", data).then((r) => r.data.data.user as User),

  // PUT /api/auth/change-password: Doi mat khau
  changePassword: (currentPassword: string, newPassword: string) =>
    api.put("/auth/change-password", { currentPassword, newPassword }).then((r) => r.data),

  // POST /api/auth/avatar: Tai anh dai dien
  uploadAvatar: (file: File) => {
    const fd = new FormData();
    fd.append("avatar", file);
    return api
      .post("/auth/avatar", fd, { headers: { "Content-Type": "multipart/form-data" } })
      .then((r) => r.data.data as { avatarUrl: string });
  },

  // GET /api/auth/sessions: Danh sach thiet bi/phien dang nhap
  sessions: () =>
    api.get("/auth/sessions").then((r) => r.data.data.items as AuthSession[]),

  // DELETE /api/auth/sessions/{id}: Dang xuat mot thiet bi
  revokeSession: (id: number) =>
    api.delete(`/auth/sessions/${id}`).then((r) => r.data.data as { revokedCurrent: boolean }),

  // DELETE /api/auth/sessions/others: Dang xuat moi thiet bi khac
  revokeOtherSessions: () =>
    api.delete("/auth/sessions/others").then((r) => r.data.data as { revokedCount: number }),

  // GET /api/auth/login-history: Lich su dang nhap
  loginHistory: (page = 1, limit = 10, status?: LoginHistory["status"]) =>
    api
      .get("/auth/login-history", { params: { page, limit, status } })
      .then((r) => r.data.data as PaginatedResult<LoginHistory>),

  // GET /api/auth/activity-logs: Nhat ky hoat dong
  activityLogs: (page = 1, limit = 10) =>
    api
      .get("/auth/activity-logs", { params: { page, limit } })
      .then((r) => r.data.data as PaginatedResult<ActivityLog>),

  // ===== Passkey (WebAuthn) =====
  passkeys: () => api.get("/auth/passkeys").then((r) => r.data.data.items as PasskeyInfo[]),
  // POST /api/auth/passkeys/register/options: Bat dau them passkey
  passkeyRegisterOptions: () =>
    api
      .post("/auth/passkeys/register/options")
      .then((r) => r.data.data as { challengeId: string; options: PublicKeyCredentialCreationOptionsJSON }),
  // POST /api/auth/passkeys/register/verify: Hoan tat them passkey
  passkeyRegisterVerify: (challengeId: string, response: RegistrationResponseJSON, name?: string) =>
    api.post("/auth/passkeys/register/verify", { challengeId, response, name }).then((r) => r.data.data.passkey as PasskeyInfo),
  // PATCH /api/auth/passkeys/{id}: Doi ten passkey
  renamePasskey: (id: number, name: string) =>
    api.patch(`/auth/passkeys/${id}`, { name }).then((r) => r.data.data.passkey as PasskeyInfo),
  // DELETE /api/auth/passkeys/{id}: Xoa passkey
  deletePasskey: (id: number) => api.delete(`/auth/passkeys/${id}`).then(() => true),
  // POST /api/auth/passkeys/login/options: Bat dau dang nhap bang passkey (challenge)
  passkeyLoginOptions: () =>
    api
      .post("/auth/passkeys/login/options")
      .then((r) => r.data.data as { challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }),
  // POST /api/auth/passkeys/login/verify: Hoan tat dang nhap bang passkey
  passkeyLoginVerify: (challengeId: string, response: AuthenticationResponseJSON) =>
    api.post("/auth/passkeys/login/verify", { challengeId, response }).then((r) => r.data.data as { user: User; accessToken: string }),

  // ===== 2FA =====
  setup2FA: () =>
    api.get("/auth/2fa/setup").then((r) => r.data.data as { secret: string; qrCodeDataUrl: string; otpAuthUrl: string }),

  // POST /api/auth/2fa/enable: Bat 2FA
  enable2FA: (token: string) =>
    api.post("/auth/2fa/enable", { token }).then((r) => r.data.data as { backupCodes: string[] }),

  // POST /api/auth/2fa/disable: Tat 2FA
  disable2FA: (password: string) =>
    api.post("/auth/2fa/disable", { password }).then((r) => r.data.data as { message: string }),

  // POST /api/auth/2fa/backup-codes/regenerate: Tao lai ma du phong 2FA
  regenerateBackupCodes: (password: string) =>
    api.post("/auth/2fa/backup-codes/regenerate", { password }).then((r) => r.data.data as { backupCodes: string[] }),

  // POST /api/auth/2fa/verify: Xac thuc ma 2FA khi dang nhap
  verify2FA: (twoFactorToken: string, token: string, useBackup = false) =>
    api
      .post("/auth/2fa/verify", { twoFactorToken, token, useBackup })
      .then((r) => r.data.data as { user: User; accessToken: string }),
};
