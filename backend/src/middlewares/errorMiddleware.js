/**
 * Xu ly loi tap trung (dat cuoi cung trong app.js): doi moi loi thanh JSON { success: false, message }.
 * Loi nghiep vu (AppError) tra nguyen thong bao; loi bat ngo tra 500 chung chung kem requestId,
 * con chi tiet (stack) chi ghi log va gui Sentry, khong bao gio lo ra client.
 */

import { AppError } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import { captureException } from "../observability/sentry.js";
import { singleLine } from "../utils/text.js";

/** Khong route nao khop -> 404 dang JSON (thay vi trang HTML mac dinh cua Express). */
export const notFoundHandler = (req, res) => {
  res.status(404).json({
    success: false,
    message: `Không tìm thấy endpoint ${req.method} ${req.originalUrl}`,
  });
};

/** Middleware loi cua Express (bat buoc du 4 tham so de Express nhan ra). */
export const errorHandler = (err, req, res, _next) => {
  // Known application errors — safe to expose message, no server log needed
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      message: err.message,
      ...(err.code ? { code: err.code } : {}),
      ...(err.data ? { data: err.data } : {}),
      ...(err.errors ? { errors: err.errors } : {}),
    });
  }

  // Sequelize validation/unique constraint
  if (err.name === "SequelizeValidationError" || err.name === "SequelizeUniqueConstraintError") {
    return res.status(400).json({
      success: false,
      message: "Dữ liệu không hợp lệ",
      errors: err.errors?.map((e) => ({ field: e.path, message: e.message })),
    });
  }

  // JWT errors — token expiry is normal (client refreshes automatically), not an error
  if (err.name === "JsonWebTokenError") {
    return res.status(401).json({ success: false, message: "Token không hợp lệ" });
  }
  if (err.name === "TokenExpiredError") {
    return res.status(401).json({ success: false, message: "Token hết hạn" });
  }

  // CORS blocked — 400 is more appropriate than 500
  if (err.message?.startsWith("CORS blocked")) {
    return res.status(400).json({ success: false, message: "Yêu cầu bị chặn bởi CORS" });
  }

  // Loi upload (file qua lon, qua nhieu file, sai ten truong) -> loi cua client
  if (err.name === "MulterError") {
    const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    const message =
      err.code === "LIMIT_FILE_SIZE" ? "File quá lớn" : err.code === "LIMIT_UNEXPECTED_FILE" ? "Sai tên trường file" : "File tải lên không hợp lệ";
    return res.status(status).json({ success: false, message });
  }

  // Body JSON loi cu phap / qua lon -> loi cua client, khong phai 500
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ success: false, message: "Body JSON không hợp lệ" });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ success: false, message: "Dữ liệu gửi lên quá lớn" });
  }

  // Unexpected errors — log full details server-side, never expose internals to client.
  // requestId tra ve client de nguoi dung bao loi -> tim dung dong log / su kien Sentry.
  logger.error(`[ERROR] ${req.method} ${singleLine(req.originalUrl.split("?")[0])} — ${singleLine(err.message)}`, {
    stack: err.stack,
    userId: req.user?.id,
  });
  captureException(err, {
    tags: { method: req.method, route: req.route?.path || req.originalUrl.split("?")[0] },
    userId: req.user?.id,
  });

  return res.status(500).json({
    success: false,
    message: "Lỗi server, vui lòng thử lại sau",
    ...(req.id ? { requestId: req.id } : {}),
  });
};
