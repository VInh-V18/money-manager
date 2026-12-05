// @ts-check
export class AppError extends Error {
  /** @type {string | undefined} ma loi may doc duoc (vd EMAIL_NOT_VERIFIED) */
  code;
  /** @type {unknown} du lieu kem theo cho frontend */
  data;

  /**
   * @param {string} message
   * @param {number} [statusCode]
   * @param {unknown} [errors] loi tung truong (validation)
   */
  constructor(message, statusCode = 400, errors = null) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

/** Loi kem ma may doc duoc (vd EMAIL_NOT_VERIFIED) de frontend xu ly */
/** @param {string} msg @param {number} statusCode @param {string} code @param {unknown} [data] */
export const codedError = (msg, statusCode, code, data) => {
  const err = new AppError(msg, statusCode);
  err.code = code;
  if (data) err.data = data;
  return err;
};

/** @param {string} msg @param {unknown} [errors] */
export const badRequest = (msg, errors) => new AppError(msg, 400, errors);
export const unauthorizedError = (msg = "Chưa đăng nhập") => new AppError(msg, 401);
export const forbiddenError = (msg = "Không có quyền") => new AppError(msg, 403);
export const notFoundError = (msg = "Không tìm thấy") => new AppError(msg, 404);
/** @param {string} msg */
export const conflictError = (msg) => new AppError(msg, 409);
/** @param {string} msg */
export const tooManyRequests = (msg) => new AppError(msg, 429);
