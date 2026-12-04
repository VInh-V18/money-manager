import { verifyAccessToken } from "../utils/jwt.js";
import { unauthorizedError } from "../utils/errors.js";
import { User } from "../models/index.js";
import { setContextValue } from "../utils/requestContext.js";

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

    req.user = user;
    setContextValue("userId", user.id);
    next();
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
