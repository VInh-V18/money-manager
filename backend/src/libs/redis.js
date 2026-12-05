/**
 * Ket noi Redis dung chung (TUY CHON). Khong co REDIS_URL -> client = null va moi ham thanh khong lam gi:
 * app van chay, chi mat cache dung chung, hang doi BullMQ va gioi han tan suat dung chung giua cac instance.
 * Loi Redis khong bao gio lam hong request: cac ham tu bat loi va tra null/false.
 */

import Redis from "ioredis";
import env from "../config/env.js";

let client = null;

if (env.REDIS_URL) {
  // Ket noi 1 lan khi nap module
  client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 1,  // Redis loi thi bo sau 1 lan thu, khong treo request
    connectTimeout: 3000,  // toi da 3s de ket noi
    enableOfflineQueue: false,  // chua ket noi xong thi bao loi ngay thay vi xep hang lenh
  });
  client.on("error", () => {}); // Suppress unhandled error events
}

/** Cache key-value luu dang JSON. Redis hong / chua cau hinh thi coi nhu cache trong. */
export const cache = {
  // Doc gia tri (da JSON.parse); khong co hoac loi -> null
  get: async (key) => {
    if (!client) return null;
    try {
      const val = await client.get(key);
      return val ? JSON.parse(val) : null;
    } catch {
      return null;
    }
  },
  /** @returns {Promise<boolean>} true neu da luu vao Redis (Redis loi khong lam hong app) */
  set: async (key, value, ttlSeconds = 300) => {
    if (!client) return false;
    try {
      await client.set(key, JSON.stringify(value), "EX", ttlSeconds);
      return true;
    } catch {
      return false;
    }
  },
  /** Lay va xoa trong 1 lenh MULTI: gia tri chi doc duoc 1 lan, ke ca khi chay nhieu instance */
  take: async (key) => {
    if (!client) return null;
    try {
      const [[, val]] = await client.multi().get(key).del(key).exec();
      return val ? JSON.parse(String(val)) : null;
    } catch {
      return null;
    }
  },
  // Xoa 1 khoa (bo qua loi)
  del: async (key) => {
    if (!client) return;
    try {
      await client.del(key);
    } catch {
      // ignore
    }
  },
};

/** Co cau hinh REDIS_URL hay khong (khong kiem tra co dang ket noi duoc) */
export const isRedisConfigured = () => Boolean(client);

/** Dung chung ket noi (rate limit store, hang doi...) - null neu chua cau hinh REDIS_URL */
export const getRedisClient = () => client;

/** Cho /api/health/ready: nem loi neu Redis khong tra loi PONG */
export const pingRedis = async () => {
  if (!client) throw new Error("Redis chưa cấu hình");
  const reply = await client.ping();
  if (reply !== "PONG") throw new Error(`Redis trả lời bất thường: ${reply}`);
  return { reply };
};

/** Dong ket noi khi tat server: quit nhe nhang, loi thi ngat han */
export const closeRedis = async () => {
  if (!client) return;
  try {
    await client.quit();
  } catch {
    client.disconnect();
  }
};
