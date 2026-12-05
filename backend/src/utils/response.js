/**
 * Tra thanh cong: { success: true, message?, data }
 * Tat ca response API tra theo dinh dang chuan:
 * { success: boolean, data?, message?, errors? }
 */

export const ok = (res, data = null, message = null, status = 200) => {
  return res.status(status).json({
    success: true,
    ...(message ? { message } : {}),
    data,
  });
};

/** Tao moi thanh cong: HTTP 201 */
export const created = (res, data, message = "Tạo thành công") => {
  return ok(res, data, message, 201);
};

/** Tra loi thu cong (it dung: thuong nen throw loi trong utils/errors.js) */
export const fail = (res, message = "Có lỗi xảy ra", status = 400, errors = null) => {
  return res.status(status).json({
    success: false,
    message,
    ...(errors ? { errors } : {}),
  });
};
