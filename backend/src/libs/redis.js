import Redis from "ioredis";
import env from "../config/env.js";

let client = null;

if (env.REDIS_URL) {
  client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 1,
    connectTimeout: 3000,
    enableOfflineQueue: false,
  });
  client.on("error", () => {}); // Suppress unhandled error events
}

export const cache = {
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
  del: async (key) => {
    if (!client) return;
    try {
      await client.del(key);
    } catch {
      // ignore
    }
  },
};

export const isRedisConfigured = () => Boolean(client);

/** Dung chung ket noi (rate limit store, hang doi...) - null neu chua cau hinh REDIS_URL */
export const getRedisClient = () => client;

export const pingRedis = async () => {
  if (!client) throw new Error("Redis chưa cấu hình");
  const reply = await client.ping();
  if (reply !== "PONG") throw new Error(`Redis trả lời bất thường: ${reply}`);
  return { reply };
};

export const closeRedis = async () => {
  if (!client) return;
  try {
    await client.quit();
  } catch {
    client.disconnect();
  }
};
