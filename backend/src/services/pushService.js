// @ts-check
/**
 * Thong bao day:
 *  - Web Push (VAPID) cho trinh duyet / PWA da cai: thu vien web-push, khong qua ben thu ba.
 *  - FCM HTTP v1 cho app Android/iOS (Capacitor): ky JWT service account -> access token
 *    OAuth2 (cache 50 phut) -> POST messages:send.
 * Thiet bi khong con hop le (410/404, UNREGISTERED) bi xoa; loi khac tang failureCount.
 * Chua cau hinh khoa -> bo qua im lang (app van chay, chi khong co push).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import jwt from "jsonwebtoken";
import webpush from "web-push";
import env from "../config/env.js";
import { PushSubscription } from "../models/index.js";
import { badRequest } from "../utils/errors.js";
import { logger } from "../utils/logger.js";

/** @typedef {{ title: string, body?: string, url?: string, tag?: string, severity?: string }} PushMessage */

export const hashEndpoint = (/** @type {string} */ endpoint) => crypto.createHash("sha256").update(endpoint).digest("hex");

/** Da cau hinh cap khoa VAPID cho Web Push chua */
export const isWebPushConfigured = () => Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

let vapidReady = false;
/** Nap khoa VAPID vao thu vien web-push 1 lan; tra false neu chua cau hinh */
const ensureVapid = () => {
  if (vapidReady || !isWebPushConfigured()) return isWebPushConfigured();
  webpush.setVapidDetails(String(env.VAPID_SUBJECT), String(env.VAPID_PUBLIC_KEY), String(env.VAPID_PRIVATE_KEY));
  vapidReady = true;
  return true;
};

// ----------------------------------------------------------------- FCM
/** @type {{ project_id: string, client_email: string, private_key: string } | null | undefined} */
let fcmAccount;
/** @returns {{ project_id: string, client_email: string, private_key: string } | null} */
export const fcmServiceAccount = () => {
  if (fcmAccount !== undefined) return fcmAccount;
  const raw = String(env.FCM_SERVICE_ACCOUNT || "").trim();
  /** @type {{ project_id: string, client_email: string, private_key: string } | null} */
  let account = null;
  if (raw) {
    try {
      const text = raw.startsWith("{") ? raw : fs.existsSync(raw) ? fs.readFileSync(raw, "utf8") : Buffer.from(raw, "base64").toString("utf8");
      const parsed = JSON.parse(text);
      if (parsed.project_id && parsed.client_email && parsed.private_key) account = parsed;
    } catch (err) {
      logger.error(`[push] FCM_SERVICE_ACCOUNT không hợp lệ: ${/** @type {Error} */ (err).message}`);
    }
  }
  fcmAccount = account;
  return account;
};

/** @type {{ token: string, until: number } | null} */
let fcmToken = null;
/** @type {Promise<string> | null} gui song song toi nhieu thiet bi -> chi xin token 1 lan */
let fcmTokenRequest = null;

/** Access token goi FCM (song 1 gio): dung lai ban con han; nhieu request cung luc chi xin 1 lan */
const fcmAccessToken = async () => {
  if (fcmToken && fcmToken.until > Date.now()) return fcmToken.token;
  if (!fcmTokenRequest) {
    fcmTokenRequest = requestFcmToken().finally(() => {
      fcmTokenRequest = null;
    });
  }
  return fcmTokenRequest;
};

/** Xin access token tu Google bang JWT ky boi service account Firebase */
const requestFcmToken = async () => {
  const account = fcmServiceAccount();
  if (!account) throw new Error("FCM chưa cấu hình");
  const now = Math.floor(Date.now() / 1000);
  const assertion = jwt.sign(
    { iss: account.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 },
    account.private_key,
    { algorithm: "RS256" }
  );
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!res.ok) throw new Error(`Không lấy được access token FCM (${res.status})`);
  const data = /** @type {{ access_token: string, expires_in: number }} */ (await res.json());
  fcmToken = { token: data.access_token, until: Date.now() + Math.min(data.expires_in - 600, 3000) * 1000 };
  return fcmToken.token;
};

/** @param {string} token @param {PushMessage} message @returns {Promise<"ok" | "gone" | "error">} */
const sendFcm = async (token, message) => {
  const account = fcmServiceAccount();
  if (!account) return "error";
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await fcmAccessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: message.title, body: message.body || "" },
        data: { url: message.url || "/", tag: message.tag || "" },
        android: { priority: message.severity === "danger" ? "HIGH" : "NORMAL", notification: { tag: message.tag || undefined } },
      },
    }),
  });
  if (res.ok) return "ok";
  const text = await res.text().catch(() => "");
  if (res.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(text)) return "gone";
  logger.warn(`[push] FCM lỗi ${res.status}: ${text.slice(0, 200)}`);
  return "error";
};

// ----------------------------------------------------------------- dang ky thiet bi
/**
 * @param {number} userId
 * @param {{ kind: "webpush", subscription: { endpoint: string, keys: { p256dh: string, auth: string } } } | { kind: "fcm", token: string, platform?: string }} input
 * @param {{ userAgent?: string }} [meta]
 */
export const saveSubscription = async (userId, input, { userAgent } = {}) => {
  const endpoint = input.kind === "webpush" ? input.subscription.endpoint : input.token;
  if (input.kind === "webpush" && !/^https:\/\//.test(endpoint)) throw badRequest("Endpoint push không hợp lệ");
  const values = {
    userId,
    kind: input.kind,
    endpoint,
    endpointHash: hashEndpoint(endpoint),
    keys: input.kind === "webpush" ? input.subscription.keys : null,
    platform: input.kind === "fcm" ? input.platform || "android" : "web",
    userAgent: userAgent?.slice(0, 300) || null,
    failureCount: 0,
  };
  // thiet bi doi tai khoan -> chuyen dang ky sang tai khoan moi (moi thiet bi chi 1 chu)
  const existing = await PushSubscription.findOne({ where: { endpointHash: values.endpointHash } });
  if (existing) await existing.update(values);
  else await PushSubscription.create(values);
  return { saved: true };
};

/** @param {number} userId @param {string} endpoint */
export const removeSubscription = async (userId, endpoint) => ({
  removed: (await PushSubscription.destroy({ where: { userId, endpointHash: hashEndpoint(endpoint) } })) > 0,
});

/** Cho frontend biet kenh nao dang bat (va khoa cong khai VAPID de dang ky Web Push) */
export const pushConfig = () => ({
  webPush: { enabled: isWebPushConfigured(), publicKey: isWebPushConfigured() ? env.VAPID_PUBLIC_KEY : null },
  fcm: { enabled: Boolean(fcmServiceAccount()) },
});

// ----------------------------------------------------------------- gui
/**
 * Gui toi moi thiet bi cua nguoi dung.
 * @param {number} userId
 * @param {PushMessage} message
 * @returns {Promise<{ sent: number, removed: number, failed: number }>}
 */
export const sendPushToUser = async (userId, message) => {
  const subs = await PushSubscription.findAll({ where: { userId } });
  const stats = { sent: 0, removed: 0, failed: 0 };
  if (!subs.length) return stats;
  const payload = JSON.stringify({ title: message.title, body: message.body || "", url: message.url || "/", tag: message.tag || undefined });
  await Promise.all(
    subs.map(async (/** @type {any} */ sub) => {
      /** @type {"ok" | "gone" | "error"} */
      let outcome = "error";
      try {
        if (sub.kind === "webpush") {
          if (!ensureVapid()) return;
          await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload, { TTL: 6 * 3600, urgency: message.severity === "danger" ? "high" : "normal" });
          outcome = "ok";
        } else {
          if (!fcmServiceAccount()) return;
          outcome = await sendFcm(sub.endpoint, message);
        }
      } catch (err) {
        const status = /** @type {{ statusCode?: number }} */ (err).statusCode;
        outcome = status === 404 || status === 410 ? "gone" : "error";
        if (outcome === "error") logger.warn(`[push] Gửi lỗi (sub ${sub.id}): ${/** @type {Error} */ (err).message}`);
      }
      if (outcome === "ok") {
        stats.sent += 1;
        await sub.update({ lastSuccessAt: new Date(), failureCount: 0 });
      } else if (outcome === "gone" || sub.failureCount >= 9) {
        // trinh duyet da huy dang ky / app go cai -> xoa; loi lien tiep 10 lan cung xoa
        stats.removed += 1;
        await sub.destroy();
      } else {
        stats.failed += 1;
        await sub.update({ failureCount: sub.failureCount + 1 });
      }
    })
  );
  return stats;
};

/** Chi cho test */
export const resetPushForTesting = () => {
  vapidReady = false;
  fcmAccount = undefined;
  fcmToken = null;
  fcmTokenRequest = null;
};
