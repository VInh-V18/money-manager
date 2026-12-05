/**
 * Ky va xac minh cac loai JWT. Moi loai token dung 1 khoa rieng nen khong the dung loai nay thay loai kia:
 * access (15 phut), refresh (7 ngay, co jti ngau nhien), thu thach 2FA (5 phut), huy dang ky bao cao (180 ngay).
 */

import jwt from "jsonwebtoken";
import crypto from "crypto";
import env from "../config/env.js";

/** Access token gui kem header Authorization; payload { id, sid } (sid = id phien dang nhap) */
export const signAccessToken = (payload) =>
  jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
  });

/** Refresh token luu trong cookie httpOnly; jti ngau nhien de 2 token cap cung giay van khac nhau */
export const signRefreshToken = (payload) =>
  jwt.sign({ ...payload, jti: crypto.randomUUID() }, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN,
  });

/** Nem loi neu sai chu ky hoac het han (errorMiddleware doi thanh 401) */
export const verifyAccessToken = (token) =>
  jwt.verify(token, env.JWT_ACCESS_SECRET);

export const verifyRefreshToken = (token) =>
  jwt.verify(token, env.JWT_REFRESH_SECRET);

/**
 * 2FA challenge token — signed with JWT_2FA_SECRET (separate from JWT_ACCESS_SECRET).
 *
 * Using a separate secret prevents token-confusion: a 2FA challenge token verified
 * against JWT_ACCESS_SECRET would fail, so it cannot be used as an access token
 * in the Authorization header even if intercepted.
 */
export const sign2FAChallengeToken = (userId) =>
  jwt.sign({ id: userId, scope: "2fa_challenge" }, env.JWT_2FA_SECRET, { expiresIn: "5m" });

/** Chi chap nhan token co scope 2fa_challenge (chong dung nham token khac) */
export const verify2FAChallengeToken = (token) => {
  const payload = jwt.verify(token, env.JWT_2FA_SECRET);
  if (payload.scope !== "2fa_challenge") throw new Error("Invalid 2FA token scope");
  return payload;
};

/**
 * Token huy dang ky bao cao email (link trong thu + header List-Unsubscribe).
 * Ky bang khoa DAN XUAT rieng -> khong bao gio verify duoc nhu access token.
 */
const unsubscribeKey = () => crypto.createHmac("sha256", env.JWT_ACCESS_SECRET).update("report-unsubscribe:v1").digest();

export const signUnsubscribeToken = (userId) =>
  jwt.sign({ id: userId, scope: "report_unsubscribe" }, unsubscribeKey(), { expiresIn: "180d" });

export const verifyUnsubscribeToken = (token) => {
  const payload = jwt.verify(String(token || ""), unsubscribeKey());
  if (payload.scope !== "report_unsubscribe" || !Number.isInteger(payload.id)) throw new Error("Invalid unsubscribe token");
  return payload;
};
