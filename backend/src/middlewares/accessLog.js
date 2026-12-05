import { logger } from "../utils/logger.js";

const SKIP = new Set(["/api/health", "/api/health/ready"]);

/**
 * Access log co cau truc (thay morgan): 1 ban ghi / request, kem requestId, userId,
 * thoi gian xu ly. 5xx -> error, 4xx -> warn, con lai -> http.
 * Khong ghi query string (co the chua email/token reset) - chi path.
 */
export const accessLog = (req, res, next) => {
  const started = process.hrtime.bigint();
  res.on("finish", () => {
    const path = req.originalUrl.split("?")[0];
    if (SKIP.has(path)) return;
    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    const status = res.statusCode;
    const level = status >= 500 ? "error" : status >= 400 ? "warn" : "http";
    logger.log(level, `${req.method} ${path} ${status} ${durationMs.toFixed(1)}ms`, {
      type: "access",
      method: req.method,
      path,
      status,
      durationMs: Math.round(durationMs * 10) / 10,
      bytes: Number(res.getHeader("content-length")) || undefined,
      ip: req.ip,
      userId: req.user?.id,
      requestId: req.id,
    });
  });
  next();
};
