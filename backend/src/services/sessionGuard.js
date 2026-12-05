// @ts-check
/**
 * Thu hoi phien tuc thi: access token mang `sid` (id dong refresh_tokens). Moi request
 * kiem tra phien con hieu luc (cache 10s/instance) -> "Đăng xuất thiết bị" co tac dung
 * ngay voi API, va socket cua thiet bi do bi ngat + bao "session:revoked" de app ve
 * man dang nhap ngay lap tuc thay vi doi access token het han.
 */
import { Op } from "sequelize";
import { RefreshToken } from "../models/index.js";
import { getIo } from "../utils/socket.js";
import { logger } from "../utils/logger.js";

const TTL_MS = 10_000;
const MAX_ENTRIES = 5000;
/** @type {Map<number, { active: boolean, until: number }>} */
const cache = new Map();

/**
 * @param {number} sid
 * @param {number} userId
 * @returns {Promise<boolean>}
 */
export const isSessionActive = async (sid, userId) => {
  const hit = cache.get(sid);
  if (hit && hit.until > Date.now()) return hit.active;
  const row = await RefreshToken.findOne({ where: { id: sid, userId }, attributes: ["id", "revoked", "expiresAt"] });
  const active = Boolean(row && !row.get("revoked") && /** @type {Date} */ (row.get("expiresAt")) > new Date());
  if (cache.size >= MAX_ENTRIES) cache.clear();
  cache.set(sid, { active, until: Date.now() + TTL_MS });
  return active;
};

/**
 * Id cac phien con hieu luc cua nguoi dung (lay TRUOC khi thu hoi de biet can ngat ai)
 * @param {number} userId
 * @param {object} [where]
 * @returns {Promise<number[]>}
 */
export const activeSessionIds = async (userId, where = {}) => {
  /** @type {Array<{ get(key: string): unknown }>} */
  const rows = await RefreshToken.findAll({ where: { userId, revoked: false, expiresAt: { [Op.gt]: new Date() }, ...where }, attributes: ["id"] });
  return rows.map((row) => Number(row.get("id")));
};

/**
 * Bao + ngat socket cua cac phien vua bi thu hoi.
 * @param {number} userId
 * @param {number[]} sids
 * @param {string} [reason]
 * @returns {Promise<number>} so socket da ngat
 */
export const kickSessions = async (userId, sids, reason = "revoked") => {
  for (const sid of sids) cache.delete(sid);
  const io = getIo();
  if (!io || !sids.length) return 0;
  try {
    const sockets = await io.in(`user:${userId}`).fetchSockets();
    let kicked = 0;
    for (const socket of sockets) {
      if (!sids.includes(socket.data?.sid)) continue;
      socket.emit("session:revoked", { reason });
      socket.disconnect(true);
      kicked += 1;
    }
    return kicked;
  } catch (err) {
    logger.warn(`[auth] Không ngắt được socket của phiên đã thu hồi: ${/** @type {Error} */ (err).message}`);
    return 0;
  }
};

/** Chi cho test */
export const resetSessionCacheForTesting = () => cache.clear();
