/**
 * Xac thuc va phan quyen cho route can dang nhap.
 * - protectedRoute: kiem tra access token, nap req.user, chan token cu sau khi doi mat khau / phien bi thu hoi,
 *   roi gioi han tan suat theo nguoi dung.
 * - requireRoles / requireAdmin: chi cho vai tro duoc phep (khu quan tri).
 * - ownerOnly: nap ban ghi theo :id va bat buoc thuoc nguoi dung hien tai.
 */

import env from "../config/env.js";
import { MINUTE, createRateLimiter, isReadRequest } from "./rateLimiters.js";
import { verifyAccessToken } from "../utils/jwt.js";
import { codedError, unauthorizedError } from "../utils/errors.js";
import { User } from "../models/index.js";
import { setContextValue } from "../utils/requestContext.js";
import { isSessionActive } from "../services/sessionGuard.js";

/**
 * Gioi han theo NGUOI DUNG (bo sung cho gioi han theo IP o app.js): 1 tai khoan bi lo token
 * hoac script loi khong the ban API vo han tu nhieu IP. Doc va ghi tinh rieng.
 */
const userLimiter = createRateLimiter({
  name: "user",
  windowMs: MINUTE,
  limit: (req) => (isReadRequest(req) ? env.USER_RATE_LIMIT_READ : env.USER_RATE_LIMIT_WRITE),
  key: (req) => `${req.user.id}:${isReadRequest(req) ? "r" : "w"}`,
  message: "Tài khoản gửi quá nhiều yêu cầu, vui lòng thử lại sau ít phút",
});

/**
 * Bao ve route private. Lay token tu header Authorization: Bearer ...
 * Sau khi verify -> gan req.user (instance User, da loai password)
 */
export const protectedRoute = async (req, res, next) => {
  try {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith("Bearer ")) {
      return next(unauthorizedError("Thiếu access token"));
    }
    // Lay phan sau "Bearer " roi xac minh chu ky + han dung (loi -> errorMiddleware tra 401)
    const token = auth.split(" ")[1];
    const payload = verifyAccessToken(token);

    // Nap nguoi dung moi request (khong lay truong bi mat) -> bi xoa / doi quyen thi co hieu luc ngay
    const user = await User.findByPk(payload.id, {
      attributes: { exclude: ["hashedPassword", "twoFactorSecret"] },
    });
    if (!user) return next(unauthorizedError("User không tồn tại"));

    // Token phat hanh truoc lan doi/dat lai mat khau gan nhat -> vo hieu
    // (cho phep lech 1s vi iat chi co do phan giai giay)
    if (
      user.passwordChangedAt &&
      typeof payload.iat === "number" &&
      payload.iat * 1000 < new Date(user.passwordChangedAt).getTime() - 1000
    ) {
      return next(unauthorizedError("Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại"));
    }

    // phien da bi dang xuat tu xa (Cai dat -> Thiet bi) -> chan ngay, khong doi token het han
    if (payload.sid && !(await isSessionActive(payload.sid, user.id))) {
      return next(codedError("Phiên đăng nhập này đã bị đăng xuất", 401, "SESSION_REVOKED"));
    }

    req.user = user;
    req.auth = { sid: payload.sid ?? null };  // id phien dang nhap (dung khi dang xuat tung thiet bi)
    setContextValue("userId", user.id);  // moi dong log sau do tu kem userId
    // Cuoi cung moi dem tan suat (can req.user de dem theo nguoi dung)
    return userLimiter(req, res, next);
  } catch (err) {
    next(err);
  }
};

/** Cac vai tro nhan vien duoc vao khu vuc quan tri (it nhat la xem) */
export const STAFF_ROLES = ["ADMIN", "SUPER_ADMIN", "SUPPORT", "AUDITOR"];

/** Chi cho phep cac vai tro duoc liet ke */
export const requireRoles = (...roles) => {
  const allowed = new Set(roles);
  const middleware = (req, res, next) => {
    if (!req.user || !allowed.has(req.user.role)) {
      return res.status(403).json({ success: false, message: "Bạn không có quyền thực hiện thao tác này" });
    }
    next();
  };
  middleware.openapi = { roles }; // cho tai lieu OpenAPI
  return middleware;
};

/** Khu quan tri: moi vai tro nhan vien deu vao duoc (tung thao tac co the han che them). */
export const requireAdmin = requireRoles(...STAFF_ROLES);

/**
 * Middleware bao dam resource thuoc ve user hien tai.
 * Dung sau protectedRoute. Nhan ten field trong req.params (mac dinh "id")
 * va Model -> tu dong load va check userId
 *
 * Cach dung:
 *   router.get("/:id", protectedRoute, ownerOnly(Wallet), controller.detail)
 */
export const ownerOnly = (Model, paramName = "id", attachAs = "resource") => {
  return async (req, res, next) => {
    try {
      const id = req.params[paramName];
      const item = await Model.findByPk(id);
      if (!item) {
        return res.status(404).json({ success: false, message: "Không tìm thấy" });
      }
      if (item.userId !== req.user.id) {
        return res.status(403).json({ success: false, message: "Không có quyền" });
      }
      req[attachAs] = item;
      next();
    } catch (err) {
      next(err);
    }
  };
};
