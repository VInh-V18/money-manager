import crypto from "crypto";

/** SHA-256 hex - dung de luu OTP, reset token, refresh token thay vi ban ro */
export const hashToken = (value) => crypto.createHash("sha256").update(String(value)).digest("hex");

/** So sanh hang so thoi gian (chong timing attack) */
export const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
