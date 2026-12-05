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

export type SignInResult =
  | { user: User; accessToken: string; requires2FA?: undefined }
  | { requires2FA: true; twoFactorToken: string; user?: undefined; accessToken?: undefined };

export const authService = {
  signUp: (data: { username: string; email: string; password: string; displayName: string }) =>
    api.post("/auth/signup", data).then((r) => r.data.data as { email: string; verificationRequired: boolean }),

  signIn: (identifier: string, password: string) =>
    api.post("/auth/signin", { identifier, password }).then((r) => r.data.data as SignInResult),

  signOut: () => api.post("/auth/signout").then((r) => r.data),

  refresh: () => api.post("/auth/refresh").then((r) => r.data.data as { accessToken: string }),

  oauthUrl: (provider: OAuthProvider) => `${API_BASE_URL}/auth/oauth/${provider}`,

  fetchMe: () => api.get("/auth/me").then((r) => r.data.data.user as User),

  verifyEmail: (email: string, code: string) =>
    api.post("/auth/verify-email", { email, code }).then((r) => r.data),

  resendVerifyOtp: (email: string) =>
    api.post("/auth/resend-verify-otp", { email }).then((r) => r.data),

  forgotPassword: (email: string) =>
    api.post("/auth/forgot-password", { email }).then((r) => r.data as {
      success: boolean;
      message: string;
      data?: { sent?: boolean };
    }),

  verifyResetOtp: (email: string, code: string) =>
    api.post("/auth/verify-reset-otp", { email, code }).then((r) => r.data.data as { resetToken: string }),

  resetPassword: (data: { email: string; resetToken: string; newPassword: string }) =>
    api.post("/auth/reset-password", data).then((r) => r.data),

  updateProfile: (data: Partial<Pick<User, "displayName" | "bio" | "phone" | "defaultCurrency" | "timezone">>) =>
    api.put("/auth/profile", data).then((r) => r.data.data.user as User),

  changePassword: (currentPassword: string, newPassword: string) =>
    api.put("/auth/change-password", { currentPassword, newPassword }).then((r) => r.data),

  uploadAvatar: (file: File) => {
    const fd = new FormData();
    fd.append("avatar", file);
    return api
      .post("/auth/avatar", fd, { headers: { "Content-Type": "multipart/form-data" } })
      .then((r) => r.data.data as { avatarUrl: string });
  },

  sessions: () =>
    api.get("/auth/sessions").then((r) => r.data.data.items as AuthSession[]),

  revokeSession: (id: number) =>
    api.delete(`/auth/sessions/${id}`).then((r) => r.data.data as { revokedCurrent: boolean }),

  revokeOtherSessions: () =>
    api.delete("/auth/sessions/others").then((r) => r.data.data as { revokedCount: number }),

  loginHistory: (page = 1, limit = 10, status?: LoginHistory["status"]) =>
    api
      .get("/auth/login-history", { params: { page, limit, status } })
      .then((r) => r.data.data as PaginatedResult<LoginHistory>),

  activityLogs: (page = 1, limit = 10) =>
    api
      .get("/auth/activity-logs", { params: { page, limit } })
      .then((r) => r.data.data as PaginatedResult<ActivityLog>),

  // ===== Passkey (WebAuthn) =====
  passkeys: () => api.get("/auth/passkeys").then((r) => r.data.data.items as PasskeyInfo[]),
  passkeyRegisterOptions: () =>
    api
      .post("/auth/passkeys/register/options")
      .then((r) => r.data.data as { challengeId: string; options: PublicKeyCredentialCreationOptionsJSON }),
  passkeyRegisterVerify: (challengeId: string, response: RegistrationResponseJSON, name?: string) =>
    api.post("/auth/passkeys/register/verify", { challengeId, response, name }).then((r) => r.data.data.passkey as PasskeyInfo),
  renamePasskey: (id: number, name: string) =>
    api.patch(`/auth/passkeys/${id}`, { name }).then((r) => r.data.data.passkey as PasskeyInfo),
  deletePasskey: (id: number) => api.delete(`/auth/passkeys/${id}`).then(() => true),
  passkeyLoginOptions: () =>
    api
      .post("/auth/passkeys/login/options")
      .then((r) => r.data.data as { challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }),
  passkeyLoginVerify: (challengeId: string, response: AuthenticationResponseJSON) =>
    api.post("/auth/passkeys/login/verify", { challengeId, response }).then((r) => r.data.data as { user: User; accessToken: string }),

  // ===== 2FA =====
  setup2FA: () =>
    api.get("/auth/2fa/setup").then((r) => r.data.data as { secret: string; qrCodeDataUrl: string; otpAuthUrl: string }),

  enable2FA: (token: string) =>
    api.post("/auth/2fa/enable", { token }).then((r) => r.data.data as { backupCodes: string[] }),

  disable2FA: (password: string) =>
    api.post("/auth/2fa/disable", { password }).then((r) => r.data.data as { message: string }),

  regenerateBackupCodes: (password: string) =>
    api.post("/auth/2fa/backup-codes/regenerate", { password }).then((r) => r.data.data as { backupCodes: string[] }),

  verify2FA: (twoFactorToken: string, token: string, useBackup = false) =>
    api
      .post("/auth/2fa/verify", { twoFactorToken, token, useBackup })
      .then((r) => r.data.data as { user: User; accessToken: string }),
};
