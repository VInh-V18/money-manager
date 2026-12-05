// @ts-check
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";

/**
 * Ngu canh theo tung request (requestId, userId...) di xuyen qua moi ham async
 * ma khong can truyen tham so -> logger tu gan requestId vao moi dong log, loi gui
 * Sentry co kem requestId de doi chieu voi log va voi header X-Request-Id client nhan.
 */
/**
 * @typedef {{ requestId?: string, userId?: number, jobName?: string, [key: string]: unknown }} RequestContext
 */

/** @type {AsyncLocalStorage<RequestContext>} */
const storage = new AsyncLocalStorage();

// X-Request-Id tu ben ngoai chi duoc nhan khi dung dinh dang an toan (chong chen ky tu la vao log)
const VALID_ID = /^[A-Za-z0-9._:-]{8,64}$/;

/** Lay context hien tai (hoac undefined khi o ngoai request: cron, script...) */
export const getRequestContext = () => storage.getStore();

/**
 * Chay fn trong mot context moi (dung cho cron job: jobName thay cho requestId)
 * @template T
 * @param {RequestContext} context
 * @param {() => T} fn
 * @returns {T}
 */
export const runWithContext = (context, fn) => storage.run({ ...context }, fn);

/** Gan them thong tin vao context dang chay (vd userId sau khi xac thuc) @param {string} key @param {unknown} value */
export const setContextValue = (key, value) => {
  const store = storage.getStore();
  if (store) store[key] = value;
};

/** Ma request ngau nhien (UUID v4) */
export const newRequestId = () => crypto.randomUUID();

/**
 * Middleware dat dau tien: nhan X-Request-Id tu proxy/client neu hop le (de noi
 * chuoi log giua nginx -> backend), khong thi tu sinh; tra lai qua header.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {import("express").NextFunction} next
 */
export const requestContextMiddleware = (req, res, next) => {
  const incoming = req.get("x-request-id");
  const requestId = incoming && VALID_ID.test(incoming) ? incoming : newRequestId();
  req.id = requestId;
  res.setHeader("X-Request-Id", requestId);
  storage.run({ requestId }, () => next());
};
