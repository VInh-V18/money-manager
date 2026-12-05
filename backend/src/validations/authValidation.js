/**
 * Schema zod cho API dang ky, dang nhap, OTP, mat khau, 2FA, passkey: kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";

export const signUpSchema = z.object({  // POST /api/auth/signup
  username: z
    .string()
    .min(3, "Username tối thiểu 3 ký tự")
    .max(50, "Username tối đa 50 ký tự")
    .regex(/^[a-zA-Z0-9_]+$/, "Username chỉ gồm chữ, số, dấu gạch dưới"),
  email: z.string().email("Email không hợp lệ").max(255),
  password: z
    .string()
    .min(8, "Mật khẩu tối thiểu 8 ký tự")
    .max(100, "Mật khẩu tối đa 100 ký tự"),
  displayName: z.string().min(1, "Vui lòng nhập họ tên").max(255),
});

export const signInSchema = z.object({  // POST /api/auth/signin
  // co the dang nhap bang username hoac email
  identifier: z.string().min(1, "Vui lòng nhập email hoặc username"),
  password: z.string().min(1, "Vui lòng nhập mật khẩu"),
});

export const verifyOtpSchema = z.object({  // POST /api/auth/verify-email, POST /api/auth/verify-reset-otp (bo truong purpose)
  email: z.string().email(),
  code: z.string().length(6, "OTP gồm 6 ký tự số"),
  // verify_email | reset_password
  purpose: z.enum(["verify_email", "reset_password"]),
});

export const resendOtpSchema = z.object({  // POST /api/auth/resend-verify-otp (bo truong purpose)
  email: z.string().email(),
  purpose: z.enum(["verify_email", "reset_password"]),
});

export const forgotPasswordSchema = z.object({  // POST /api/auth/forgot-password
  email: z.string().email(),
});

export const resetPasswordSchema = z.object({  // POST /api/auth/reset-password
  email: z.string().email(),
  // resetToken duoc tra ve sau khi verify OTP thanh cong
  resetToken: z.string().min(10),
  newPassword: z.string().min(8).max(100),
});

export const changePasswordSchema = z.object({  // PUT /api/auth/change-password
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(100),
});

export const updateProfileSchema = z.object({  // PUT /api/auth/profile
  displayName: z.string().min(1).max(255).optional(),
  bio: z.string().max(500).optional(),
  phone: z.string().max(20).optional().nullable(),
  defaultCurrency: z.string().max(10).optional(),
  timezone: z.string().max(50).optional(),
});

// ===== 2FA =====
export const twoFactorVerifySchema = z.object({  // POST /api/auth/2fa/verify
  twoFactorToken: z.string().min(10).max(2000),
  token: z.string().trim().min(6).max(32),
  useBackup: z.boolean().optional().default(false),
});

export const twoFactorEnableSchema = z.object({  // POST /api/auth/2fa/enable
  token: z.string().trim().regex(/^\d{6}$/, "Mã TOTP gồm 6 chữ số"),
});

export const passwordConfirmSchema = z.object({  // POST /api/auth/2fa/disable, POST /api/auth/2fa/backup-codes/regenerate
  password: z.string().min(1, "Vui lòng nhập mật khẩu"),
});

// ===== Passkey (WebAuthn) =====
// response la JSON do trinh duyet tra ve (thu vien kiem tra chi tiet khi xac minh)
const webauthnResponse = z
  .object({ id: z.string().min(1).max(1024), rawId: z.string().max(1024), type: z.literal("public-key") })
  .loose();

export const passkeyRegisterSchema = z.object({  // POST /api/auth/passkeys/register/verify
  challengeId: z.uuid(),
  response: webauthnResponse,
  name: z.string().trim().max(100).optional(),
});

export const passkeyLoginSchema = z.object({  // POST /api/auth/passkeys/login/verify
  challengeId: z.uuid(),
  response: webauthnResponse,
});

export const passkeyRenameSchema = z.object({ name: z.string().trim().min(1).max(100) });  // PATCH /api/auth/passkeys/:id
