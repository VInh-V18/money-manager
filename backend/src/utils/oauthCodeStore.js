/**
 * Short-lived one-time code store for OAuth token exchange.
 *
 * Keeps access tokens out of redirect URLs (OWASP A07).
 * After OAuth, we redirect with a short-lived opaque code; the frontend
 * exchanges the code for the actual token via a POST request.
 *
 * Dung Redis khi co (nhieu instance dung chung), khong thi luu trong RAM.
 * TTL ngan (60s) — du de frontend doi code.
 */
import crypto from "crypto";
import { cache } from "../libs/redis.js";

const TTL_SECONDS = 60;
const CACHE_PREFIX = "oauth_code:";

// In-memory fallback when Redis is not configured
const memStore = new Map(); // code -> { accessToken, refreshToken, expiresAt }

/** Luu tam trong RAM kem thoi diem het han */
const memSet = (code, value) => {
  memStore.set(code, { ...value, expiresAt: Date.now() + TTL_SECONDS * 1000 });
};

/** Doc tu RAM; het han thi xoa va coi nhu khong co */
const memGet = (code) => {
  const entry = memStore.get(code);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memStore.delete(code);
    return null;
  }
  return entry;
};

const memDel = (code) => memStore.delete(code);

// Purge expired entries every 5 minutes to prevent memory leaks
setInterval(() => {
  const now = Date.now();
  for (const [key, val] of memStore.entries()) {
    if (now > val.expiresAt) memStore.delete(key);
  }
}, 5 * 60 * 1000).unref();

/**
 * Luu token, tra ve code dung 1 lan.
 * Redis (dung chung moi instance) la noi luu chinh; chi giu trong RAM khi khong ghi duoc Redis.
 * Khong ghi ca 2 noi: ban sao trong RAM cua instance nay se cho doi lai code da dung o instance khac.
 */
export const createOAuthCode = async (value) => {
  const code = crypto.randomBytes(32).toString("hex");
  const storedInRedis = await cache.set(`${CACHE_PREFIX}${code}`, value, TTL_SECONDS);
  if (!storedInRedis) memSet(code, value);
  return code;
};

/**
 * Doi code lay token (xoa ngay khi doc, nguyen tu). null neu sai / het han / da dung.
 */
export const consumeOAuthCode = async (code) => {
  if (!code || typeof code !== "string" || !/^[0-9a-f]{64}$/.test(code)) {
    return null;
  }
  const fromRedis = await cache.take(`${CACHE_PREFIX}${code}`);
  if (fromRedis) return fromRedis;

  const entry = memGet(code);
  if (!entry) return null;
  memDel(code);
  // Bo truong noi bo expiresAt truoc khi tra ve
  const { expiresAt: _expiresAt, ...value } = entry;
  return value;
};
