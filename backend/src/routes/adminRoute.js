/** Route /api/admin: khu quan tri (thong ke, nguoi dung, gop y, job nen, ty gia). Chi vai tro nhan vien. */

import express from "express";
import * as ctrl from "../controllers/adminController.js";
import * as fxCtrl from "../controllers/currencyController.js";
import { manualRatesSchema } from "../validations/currencyValidation.js";
import { protectedRoute, requireAdmin, requireRoles } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import {
  updateFeedbackStatusSchema,
  updateUserRoleSchema,
} from "../validations/adminValidation.js";

const router = express.Router();
router.use(protectedRoute, requireAdmin);

// So lieu quan tri
router.get("/dashboard", ctrl.dashboard);
// Danh sach nguoi dung
router.get("/users", ctrl.listUsers);
// Tang truong nguoi dung
router.get("/user-growth", ctrl.userGrowth);
// AUDITOR / SUPPORT chi duoc xem; doi vai tro chi ADMIN tro len (kiem tra them trong controller)
// Doi vai tro nguoi dung
router.put("/users/:id/role", requireRoles("ADMIN", "SUPER_ADMIN"), validate(updateUserRoleSchema), ctrl.updateUserRole);
// Gop y cua nguoi dung
router.get("/feedback", ctrl.listFeedback);
// Cap nhat trang thai gop y
router.put(
  "/feedback/:id/status",
  requireRoles("ADMIN", "SUPER_ADMIN", "SUPPORT"),
  validate(updateFeedbackStatusSchema),
  ctrl.updateFeedbackStatus
);
// Nhat ky he thong
router.get("/system-logs", ctrl.listSystemLogs);
// Suc khoe he thong (DB, Redis, job)
router.get("/system/health", ctrl.systemHealth);
// Lich su job nen + hang doi
router.get("/system/jobs", ctrl.systemJobs);
// Chay ngay mot job nen
router.post("/system/jobs/:name/run", requireRoles("SUPER_ADMIN"), ctrl.runSystemJob);
// Cap nhat ty gia ngay
router.post("/fx/refresh", requireRoles("SUPER_ADMIN"), fxCtrl.refreshRates);
// Dat ty gia thu cong
router.put("/fx/rates", requireRoles("SUPER_ADMIN"), validate(manualRatesSchema), fxCtrl.setManualRates);

export default router;
