// @ts-check
/**
 * Cache bao cao (dashboard, bao cao theo khoang, thong ke ngay/tuan, so sanh thang, du bao).
 * Khoa cache chua "phien ban du lieu" cua nguoi dung: moi lan giao dich / vi / ngan sach...
 * thay doi (hook Sequelize, chay SAU khi transaction DB commit) phien ban tang -> khoa cu bi bo,
 * khong bao gio tra so lieu cu. Co Redis: dung chung moi instance (TTL 5 phut); khong co:
 * bo nho trong instance (TTL 60s, chay nhieu instance khong Redis thi co the tre toi 60s).
 */
import { getRedisClient } from "../libs/redis.js";
import { formatDate, today } from "../utils/date.js";
import { logger } from "../utils/logger.js";

const REDIS_TTL_SECONDS = 300;
const LOCAL_TTL_MS = 60_000;
const LOCAL_MAX = 2000;
/** tong dung luong JSON giu trong bo nho (Render free 512MB -> giu duoi 24MB) */
export const LOCAL_MAX_BYTES = 24 * 1024 * 1024;

/** @type {Map<string, { value: unknown, until: number, bytes: number }>} */
const local = new Map();
let localBytes = 0;
/** @type {Map<number, number>} */
const localVersions = new Map();
let localGlobalVersion = 0;

/** @param {number} userId @returns {Promise<string | null>} null: khong doc duoc Redis -> bo qua cache */
const versionOf = async (userId) => {
  const redis = getRedisClient();
  if (redis) {
    try {
      const [user, global] = await redis.mget(`rc:v:${userId}`, "rc:v:global");
      return `${Number(user) || 0}.${Number(global) || 0}`;
    } catch {
      return null;
    }
  }
  return `${localVersions.get(userId) || 0}.${localGlobalVersion}`;
};

/** Du lieu cua cac nguoi dung nay vua doi @param {Array<number | null | undefined>} userIds */
export const invalidateUserReports = async (userIds) => {
  const unique = [...new Set(userIds.filter((id) => Number.isInteger(Number(id)) && Number(id) > 0).map(Number))];
  const redis = getRedisClient();
  for (const id of unique) {
    localVersions.set(id, (localVersions.get(id) || 0) + 1);
    if (redis) await redis.incr(`rc:v:${id}`).catch(() => {});
  }
};

/** Thay doi khong xac dinh duoc nguoi dung (vd quy doi ty gia hang loat) -> bo toan bo cache */
export const invalidateAllReports = async () => {
  localGlobalVersion += 1;
  local.clear();
  localBytes = 0;
  const redis = getRedisClient();
  if (redis) await redis.incr("rc:v:global").catch(() => {});
};

/** @param {string} key @param {unknown} value @param {number} bytes */
const remember = (key, value, bytes) => {
  if (bytes > LOCAL_MAX_BYTES / 8) return; // ket qua qua lon: khong giu trong bo nho
  const old = local.get(key);
  if (old) localBytes -= old.bytes;
  // day: bo ban ghi cu nhat (Map giu thu tu chen) cho toi khi du cho
  while (local.size && (local.size >= LOCAL_MAX || localBytes + bytes > LOCAL_MAX_BYTES)) {
    const [oldestKey, oldest] = /** @type {[string, { bytes: number }]} */ (local.entries().next().value);
    local.delete(oldestKey);
    localBytes -= oldest.bytes;
  }
  local.set(key, { value, until: Date.now() + LOCAL_TTL_MS, bytes });
  localBytes += bytes;
};

/** Dung luong cache trong instance (cho test / health) */
export const localCacheStats = () => ({ entries: local.size, bytes: localBytes });

/**
 * @template T
 * @param {number} userId
 * @param {string} name ten bao cao
 * @param {unknown} params tham so (khoang ngay, bo loc...)
 * @param {() => Promise<T>} compute
 * @returns {Promise<T>} ban JSON thuan (giong ket qua res.json)
 */
export const cachedReport = async (userId, name, params, compute) => {
  const version = await versionOf(userId);
  if (version === null) return compute();
  // ngay hom nay nam trong khoa: "thang nay", du bao... doi theo ngay
  const key = `rc:${userId}:${version}:${formatDate(today())}:${name}:${JSON.stringify(params ?? null)}`;
  const hit = local.get(key);
  if (hit && hit.until > Date.now()) return /** @type {T} */ (hit.value);
  const redis = getRedisClient();
  if (redis) {
    const raw = await redis.get(key).catch(() => null);
    if (raw) {
      const value = JSON.parse(raw);
      remember(key, value, raw.length);
      return value;
    }
  }
  const json = JSON.stringify(await compute()) ?? "null";
  const plain = JSON.parse(json);
  remember(key, plain, json.length);
  if (redis) await redis.set(key, json, "EX", REDIS_TTL_SECONDS).catch(() => {});
  return plain;
};

/**
 * Chay sau khi transaction DB commit (neu co): invalidate truoc commit thi request song song
 * co the tinh lai tu du lieu cu va cache vao phien ban moi.
 * @param {{ transaction?: { afterCommit?: (fn: () => void) => void } | null } | undefined} options
 * @param {() => Promise<void>} fn
 */
const afterCommit = (options, fn) => {
  // Chay fn, chi ghi canh bao neu loi (xoa cache hong khong duoc lam hong thao tac ghi)
  const run = () => void fn().catch((err) => logger.warn(`[reportCache] ${err.message}`));
  if (options?.transaction?.afterCommit) options.transaction.afterCommit(run);
  else run();
};

/** @param {any} where */
const userIdFromWhere = (where) => {
  const id = where?.userId;
  return typeof id === "number" || (typeof id === "string" && /^\d+$/.test(id)) ? Number(id) : null;
};

/**
 * Gan hook cho cac model anh huong bao cao.
 * @param {Record<string, any>} models
 */
export const registerReportCacheHooks = (models) => {
  const affecting = ["Transaction", "Wallet", "WalletTransfer", "WalletReconciliation", "Budget", "Category", "FixedExpense", "Debt", "FinancialGoal", "User"];
  for (const name of affecting) {
    const model = models[name];
    if (!model) continue;
    /** @param {any} instance */
    const ownerOf = (instance) => (name === "User" ? instance.id : instance.userId);
    /** @param {any} instance @param {any} options */
    const onInstance = (instance, options) => afterCommit(options, () => invalidateUserReports([ownerOf(instance)]));
    /** @param {any} options */
    const onBulk = (options) =>
      afterCommit(options, () => {
        const userId = name === "User" ? null : userIdFromWhere(options?.where);
        return userId ? invalidateUserReports([userId]) : invalidateAllReports();
      });
    for (const hook of ["afterCreate", "afterUpdate", "afterDestroy", "afterRestore"]) model.addHook(hook, "reportCache", onInstance);
    model.addHook("afterBulkCreate", "reportCache", (/** @type {any[]} */ instances, /** @type {any} */ options) =>
      afterCommit(options, () => invalidateUserReports(instances.map(ownerOf)))
    );
    for (const hook of ["afterBulkUpdate", "afterBulkDestroy", "afterBulkRestore"]) model.addHook(hook, "reportCache", onBulk);
  }
  // ty gia moi -> tong so du quy doi cua moi nguoi doi
  const rates = models.ExchangeRate;
  if (rates) {
    /** @param {...any} args */
    const onRates = (...args) => afterCommit(args[args.length - 1], invalidateAllReports);
    for (const hook of ["afterCreate", "afterUpdate", "afterDestroy", "afterBulkCreate", "afterBulkUpdate", "afterBulkDestroy"]) {
      rates.addHook(hook, "reportCache", onRates);
    }
  }
};

/** Chi cho test */
export const resetReportCacheForTesting = () => {
  local.clear();
  localBytes = 0;
  localVersions.clear();
  localGlobalVersion = 0;
};
