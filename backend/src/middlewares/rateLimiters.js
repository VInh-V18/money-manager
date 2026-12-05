// @ts-check
/**
 * Moi gioi han tan suat cua API tao qua day -> cung header, cung format loi, cung cach tat khi test.
 *
 * Them limiter moi:
 *   const fooLimiter = createRateLimiter({ name: "foo", windowMs: HOUR, limit: 10, key: byUser, message: "..." });
 *   router.post("/foo", fooLimiter, handler);
 *
 * Luu y:
 * - `name` la tien to cua key -> moi limiter co khong gian dem rieng (an toan khi sau nay dung store chung nhu Redis).
 * - Khong truyen `key` -> dem theo IP (mac dinh cua express-rate-limit, da xu ly IPv6).
 * - Route webhook doi tac (nhieu khach dung chung IP) phai dem theo token/secret, khong theo IP.
 * - Mac dinh TAT khi NODE_ENV=test de bo test khong phu thuoc thu tu chay; bat lai bang `enabledInTest`.
 */
import rateLimit from "express-rate-limit";

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;

// Thong bao mac dinh khi bi chan (HTTP 429)
const DEFAULT_MESSAGE = "Quá nhiều yêu cầu, vui lòng thử lại sau";

/** Doc/ghi: GET va HEAD la doc, con lai la ghi. @param {import("express").Request} req */
export const isReadRequest = (req) => req.method === "GET" || req.method === "HEAD";

/** Key theo nguoi dung da dang nhap (dung SAU protectedRoute). @param {any} req */
export const byUser = (req) => String(req.user.id);

/** Key theo nguoi dung neu co, khong thi theo IP. @param {any} req */
export const byUserOrIp = (req) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`);

// Bo test chay rat nhieu request lien tiep -> mac dinh khong gioi han
const isTestEnv = () => process.env.NODE_ENV === "test";

/**
 * @typedef {object} RateLimiterOptions
 * @property {string} name tien to key, duy nhat trong toan app
 * @property {number} windowMs cua so dem (ms)
 * @property {number | ((req: any) => number)} limit so yeu cau toi da trong cua so
 * @property {string} [message] thong bao loi tieng Viet tra ve khi bi chan (429)
 * @property {(req: any) => string} [key] khoa dem; bo trong -> theo IP
 * @property {(req: any) => boolean} [skip] bo qua yeu cau (vd: webhook, GET)
 * @property {boolean} [enabledInTest] van dem khi NODE_ENV=test
 */

/**
 * Tuy chon chung cho express-rate-limit. Dung truc tiep `rateLimit(rateLimitOptions(...))` khi can
 * cong cu quet bao mat (CodeQL) nhan ra day la gioi han tan suat (vd limiter toan API trong app.js).
 * @param {RateLimiterOptions} options
 */
export const rateLimitOptions = ({ name, windowMs, limit, message = DEFAULT_MESSAGE, key, skip, enabledInTest = false }) => ({
  windowMs,
  limit,
  standardHeaders: true,  // gui header RateLimit-* chuan de client biet con bao nhieu luot
  legacyHeaders: false,  // bo header X-RateLimit-* cu
  // Them tien to `name` de cac limiter khong dem chung 1 khoa
  keyGenerator: key ? (/** @type {any} */ req) => `${name}:${key(req)}` : undefined,
  skip: (/** @type {any} */ req) => (!enabledInTest && isTestEnv()) || Boolean(skip?.(req)),
  message: { success: false, message },
});

/** @param {RateLimiterOptions} options */
export const createRateLimiter = (options) => rateLimit(rateLimitOptions(options));
