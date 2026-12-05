/**
 * Gui loi len Sentry (giam sat loi production). Tuy chon: chi bat khi co SENTRY_DSN.
 * Goi `initSentry()` luc khoi dong, `captureException(err)` khi co loi bat ngo, `flushSentry()` truoc khi thoat.
 */

import { getRequestContext } from "../utils/requestContext.js";

/**
 * Sentry tuy chon: chi nap SDK khi co SENTRY_DSN (khong ton RAM/thoi gian khoi
 * dong khi tat). Loi duoc gan requestId/userId/job de doi chieu voi log.
 */
let Sentry = null;

// Ten truong nhay cam: gia tri bi thay bang "[Filtered]" truoc khi gui ra ngoai
const SENSITIVE_KEY = /pass(word)?|token|secret|authorization|cookie|otp|code|backup/i;

// Duyet de quy object (toi da 6 tang) va che gia tri cua khoa nhay cam (sua tai cho)
const scrub = (value, depth = 0) => {
  if (!value || typeof value !== "object" || depth > 6) return value;
  for (const key of Object.keys(value)) {
    if (SENSITIVE_KEY.test(key)) value[key] = "[Filtered]";
    else value[key] = scrub(value[key], depth + 1);
  }
  return value;
};

/**
 * @param {object} [options] ghi de tuy chon Sentry.init (test dung transport gia)
 * @returns {Promise<boolean>} true neu da bat
 */
export const initSentry = async (options = {}) => {
  const dsn = (options.dsn || process.env.SENTRY_DSN || "").trim();
  if (!dsn) return false;
  if (Sentry) return true;
  const mod = await import("@sentry/node");
  mod.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || "development",
    release: process.env.SENTRY_RELEASE || process.env.RENDER_GIT_COMMIT || undefined,
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE) || 0,
    sendDefaultPii: false,
    // khong tu gan body/header request; du lieu nhay cam bi loc lan nua truoc khi gui
    beforeSend: (event) => {
      if (event.request) {
        delete event.request.cookies;
        delete event.request.data;
        if (event.request.headers) scrub(event.request.headers);
      }
      if (event.extra) scrub(event.extra);
      return event;
    },
    ...options,
  });
  Sentry = mod;
  return true;
};

/**
 * Gui loi len Sentry (khong lam gi neu chua bat). Khong bao gio nem loi.
 * @param {unknown} err
 * @param {{ tags?: Record<string,string>, extra?: Record<string,unknown>, userId?: number|string }} [meta]
 */
export const captureException = (err, meta = {}) => {
  if (!Sentry) return undefined;
  try {
    return Sentry.withScope((scope) => {
      const ctx = getRequestContext();
      if (ctx?.requestId) scope.setTag("requestId", ctx.requestId);
      if (ctx?.jobName) scope.setTag("job", ctx.jobName);
      const userId = meta.userId ?? ctx?.userId;
      if (userId) scope.setUser({ id: String(userId) });
      for (const [k, v] of Object.entries(meta.tags || {})) scope.setTag(k, String(v));
      if (meta.extra) scope.setExtras(scrub(structuredClone(meta.extra)));
      return Sentry.captureException(err);
    });
  } catch {
    return undefined;
  }
};

/** Day het loi dang cho len Sentry (goi truoc khi process thoat); tra false neu loi */
export const flushSentry = async (timeoutMs = 2000) => {
  if (!Sentry) return true;
  try {
    return await Sentry.flush(timeoutMs);
  } catch {
    return false;
  }
};

/** Chi dung trong test */
export const resetSentryForTesting = async () => {
  if (Sentry) await Sentry.close(500).catch(() => {});
  Sentry = null;
};
