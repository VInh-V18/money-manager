import rateLimit from "express-rate-limit";
import env from "../config/env.js";
import { verifyAccessToken } from "../utils/jwt.js";
import { codedError, unauthorizedError } from "../utils/errors.js";
import { User } from "../models/index.js";
import { setContextValue } from "../utils/requestContext.js";
import { isSessionActive } from "../services/sessionGuard.js";

/**
 * Gioi han theo NGUOI DUNG (bo sung cho gioi han theo IP o app.js): 1 tai khoan bi lo token
 * hoac script loi khong the ban API vo han tu nhieu IP. Doc va ghi tinh rieng.
 */
const userLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: (req) => (req.method === "GET" || req.method === "HEAD" ? env.USER_RATE_LIMIT_READ : env.USER_RATE_LIMIT_WRITE),
  keyGenerator: (req) => `u:${req.user.id}:${req.method === "GET" || req.method === "HEAD" ? "r" : "w"}`,
  skip: () => env.NODE_ENV === "test",
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Tài khoản gửi quá nhiều yêu cầu, vui lòng thử lại sau ít phút" },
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
    const token = auth.split(" ")[1];
    const payload = verifyAccessToken(token);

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
    req.auth = { sid: payload.sid ?? null };
    setContextValue("userId", user.id);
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
