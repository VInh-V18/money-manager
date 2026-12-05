// @ts-check
/**
 * Passkey (WebAuthn): dang nhap khong mat khau bang van tay / khuon mat / ma PIN thiet bi.
 * - Yeu cau xac minh nguoi dung (userVerification: required) -> passkey vua la "thu ban co"
 *   vua la "ban la ai" => tuong duong 2 lop, khong hoi them ma TOTP.
 * - Credential "discoverable" (residentKey required): dang nhap khong can go ten.
 * - Challenge luu DB, dung 1 lan, song 5 phut; counter chong nhan ban authenticator.
 */
import crypto from "node:crypto";
import { Op } from "sequelize";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import env from "../config/env.js";
import { Passkey, PasskeyChallenge, User } from "../models/index.js";
import { badRequest, notFoundError, unauthorizedError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import { issueSession, recordLoginHistory } from "./authService.js";
import { writeActivityLog } from "./activityLogService.js";

/** @typedef {import("@simplewebauthn/server").RegistrationResponseJSON} RegistrationResponseJSON */
/** @typedef {import("@simplewebauthn/server").AuthenticationResponseJSON} AuthenticationResponseJSON */
/** @typedef {import("@simplewebauthn/server").AuthenticatorTransportFuture} Transport */
/** @typedef {{ userAgent?: string, ipAddress?: string }} RequestMeta */

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const MAX_PASSKEYS = 10;

/**
 * Van tay SHA-256 chung chi ky app Android ("AB:CD:...") -> origin WebAuthn cua app
 * ("android:apk-key-hash:<base64url>") ma Credential Manager gui khi passkey dung trong WebView.
 * @param {string} fingerprint
 */
export const androidOriginFromFingerprint = (fingerprint) => {
  const hex = String(fingerprint).replace(/[^0-9a-f]/gi, "");
  return hex.length === 64 ? `android:apk-key-hash:${Buffer.from(hex, "hex").toString("base64url")}` : null;
};

/** RP ID = ten mien frontend; origin = cac URL frontend duoc phep (+ app Android neu co ANDROID_CERT_SHA256) */
export const relyingParty = () => {
  // Cac origin duoc phep: WEBAUTHN_ORIGINS, mac dinh lay theo CLIENT_URLS
  const listed = (env.WEBAUTHN_ORIGINS ? env.WEBAUTHN_ORIGINS.split(",") : [...env.CLIENT_URLS])
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  const web = listed.filter((o) => /^https?:\/\//.test(o));
  const rpID = env.WEBAUTHN_RP_ID || new URL(web[0] || env.CLIENT_URL).hostname;
  const android = String(env.ANDROID_CERT_SHA256 || "")
    .split(",")
    .map((f) => androidOriginFromFingerprint(f))
    .filter((o) => o !== null);
  return { rpID, rpName: env.WEBAUTHN_RP_NAME, origins: [...new Set([...listed, ...android])] };
};

/** @param {"register" | "login"} purpose @param {string} challenge @param {number | null} [userId] @returns {Promise<string>} */
const saveChallenge = async (purpose, challenge, userId = null) => {
  const row = await PasskeyChallenge.create({
    id: crypto.randomUUID(),
    userId,
    purpose,
    challenge,
    expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
  });
  return row.id;
};

/**
 * Lay va XOA challenge trong 1 buoc: 2 request dung cung challenge -> chi 1 qua
 * @param {unknown} id
 * @param {"register" | "login"} purpose
 * @param {number | null} [userId]
 * @returns {Promise<string>}
 */
const consumeChallenge = async (id, purpose, userId = null) => {
  if (typeof id !== "string") throw badRequest("Thiếu mã thử thách passkey");
  const row = await PasskeyChallenge.findOne({ where: { id, purpose, ...(userId ? { userId } : {}) } });
  if (!row) throw badRequest("Yêu cầu passkey đã hết hạn, hãy thử lại");
  const deleted = await PasskeyChallenge.destroy({ where: { id: row.id } });
  if (deleted !== 1 || row.expiresAt < new Date()) throw badRequest("Yêu cầu passkey đã hết hạn, hãy thử lại");
  return row.challenge;
};

/** Xoa challenge da het han (job don dep goi dinh ky) */
export const cleanupPasskeyChallenges = () => PasskeyChallenge.destroy({ where: { expiresAt: { [Op.lt]: new Date() } } });

/** @param {any} p Passkey model */
const serialize = (p) => ({
  id: p.id,
  name: p.name,
  deviceType: p.deviceType,
  backedUp: p.backedUp,
  createdAt: p.createdAt,
  lastUsedAt: p.lastUsedAt,
});

/** @param {number} userId */
export const listPasskeys = async (userId) =>
  (await Passkey.findAll({ where: { userId }, order: [["createdAt", "DESC"]] })).map(serialize);

// ------------------------------------------------------------ dang ky (da dang nhap)
/** @param {number} userId */
export const startPasskeyRegistration = async (userId) => {
  const user = await User.findByPk(userId, { attributes: ["id", "username", "email", "displayName"] });
  if (!user) throw notFoundError("Không tìm thấy người dùng");
  const existing = await Passkey.findAll({ where: { userId }, attributes: ["credentialId", "transports"] });
  if (existing.length >= MAX_PASSKEYS) throw badRequest(`Mỗi tài khoản tối đa ${MAX_PASSKEYS} passkey`);
  const { rpID, rpName } = relyingParty();
  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: user.email || user.username,
    userDisplayName: user.displayName || user.username,
    // id nguoi dung trong authenticator: khong chua thong tin ca nhan
    userID: new TextEncoder().encode(`mm-${user.id}`),
    attestationType: "none",
    excludeCredentials: existing.map((/** @type {any} */ p) => ({ id: String(p.credentialId), transports: p.transports || undefined })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  const challengeId = await saveChallenge("register", options.challenge, userId);
  return { challengeId, options };
};

/**
 * @param {number} userId
 * @param {{ challengeId: string, response: RegistrationResponseJSON, name?: string }} input
 * @param {RequestMeta} [meta]
 */
export const finishPasskeyRegistration = async (userId, { challengeId, response, name }, { ipAddress } = {}) => {
  const expectedChallenge = await consumeChallenge(challengeId, "register", userId);
  const { rpID, origins } = relyingParty();
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: origins,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
  } catch (err) {
    logger.warn(`[passkey] Đăng ký thất bại user=${userId}: ${/** @type {Error} */ (err).message}`);
    throw badRequest("Không xác minh được passkey, hãy thử lại");
  }
  if (!verification.verified || !verification.registrationInfo) throw badRequest("Không xác minh được passkey, hãy thử lại");
  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  if (await Passkey.findOne({ where: { credentialId: credential.id } })) throw badRequest("Passkey này đã được đăng ký");
  const passkey = await Passkey.create({
    userId,
    credentialId: credential.id,
    publicKey: Buffer.from(credential.publicKey).toString("base64url"),
    counter: credential.counter,
    transports: credential.transports || response?.response?.transports || null,
    deviceType: credentialDeviceType,
    backedUp: credentialBackedUp,
    name: String(name || "").trim().slice(0, 100) || `Passkey ${new Date().toLocaleDateString("vi-VN")}`,
  });
  await writeActivityLog({ userId, action: "PASSKEY_ADD", entityType: "passkey", entityId: passkey.id, payload: { name: passkey.name }, ipAddress });
  return serialize(passkey);
};

/** @param {number} userId @param {number} id @param {string} name */
export const renamePasskey = async (userId, id, name) => {
  const passkey = await Passkey.findOne({ where: { id, userId } });
  if (!passkey) throw notFoundError("Không tìm thấy passkey");
  await passkey.update({ name: String(name).trim().slice(0, 100) });
  return serialize(passkey);
};

/** @param {number} userId @param {number} id @param {RequestMeta} [meta] */
export const deletePasskey = async (userId, id, { ipAddress } = {}) => {
  const passkey = await Passkey.findOne({ where: { id, userId } });
  if (!passkey) throw notFoundError("Không tìm thấy passkey");
  await passkey.destroy();
  await writeActivityLog({ userId, action: "PASSKEY_REMOVE", entityType: "passkey", entityId: id, payload: { name: passkey.name }, ipAddress });
  return { deleted: true };
};

// ------------------------------------------------------------ dang nhap (cong khai)
export const startPasskeyLogin = async () => {
  const { rpID } = relyingParty();
  // khong gui allowCredentials -> trinh duyet tu de xuat passkey cua trang nay (discoverable)
  const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
  const challengeId = await saveChallenge("login", options.challenge);
  return { challengeId, options };
};

/**
 * @param {{ challengeId: string, response: AuthenticationResponseJSON }} input
 * @param {RequestMeta} [meta]
 */
export const finishPasskeyLogin = async ({ challengeId, response }, { userAgent, ipAddress } = {}) => {
  const expectedChallenge = await consumeChallenge(challengeId, "login");
  const passkey = response?.id ? await Passkey.findOne({ where: { credentialId: String(response.id) } }) : null;
  if (!passkey) {
    await recordLoginHistory({ status: "PASSKEY_FAILED", reason: "Unknown passkey", userAgent, ipAddress });
    throw unauthorizedError("Passkey này chưa được đăng ký cho tài khoản nào");
  }
  const user = await User.findByPk(passkey.userId);
  if (!user) throw unauthorizedError("Passkey này chưa được đăng ký cho tài khoản nào");
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw unauthorizedError("Tài khoản đang bị khóa tạm thời. Vui lòng thử lại sau");
  }

  const { rpID, origins } = relyingParty();
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: origins,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: new Uint8Array(Buffer.from(passkey.publicKey, "base64url")),
        counter: Number(passkey.counter),
        transports: passkey.transports || undefined,
      },
    });
  } catch (err) {
    logger.warn(`[passkey] Đăng nhập thất bại user=${user.id}: ${/** @type {Error} */ (err).message}`);
    verification = null;
  }
  if (!verification?.verified) {
    await recordLoginHistory({ userId: user.id, email: user.email, status: "PASSKEY_FAILED", reason: "Signature verification failed", userAgent, ipAddress });
    throw unauthorizedError("Không xác minh được passkey");
  }
  if (!user.isVerified) {
    // passkey chi tao duoc khi da dang nhap -> email thuong da xac minh; phong truong hop du lieu cu
    throw unauthorizedError("Email chưa được xác thực");
  }

  await passkey.update({ counter: verification.authenticationInfo.newCounter, lastUsedAt: new Date() });
  const session = await issueSession(user, { userAgent, ipAddress });
  await recordLoginHistory({ userId: user.id, email: user.email, status: "PASSKEY_SUCCESS", userAgent, ipAddress });
  return session;
};
