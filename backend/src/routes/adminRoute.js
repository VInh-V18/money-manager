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

router.get("/dashboard", ctrl.dashboard);
router.get("/users", ctrl.listUsers);
router.get("/user-growth", ctrl.userGrowth);
// AUDITOR / SUPPORT chi duoc xem; doi vai tro chi ADMIN tro len (kiem tra them trong controller)
router.put("/users/:id/role", requireRoles("ADMIN", "SUPER_ADMIN"), validate(updateUserRoleSchema), ctrl.updateUserRole);
router.get("/feedback", ctrl.listFeedback);
router.put(
  "/feedback/:id/status",
  requireRoles("ADMIN", "SUPER_ADMIN", "SUPPORT"),
  validate(updateFeedbackStatusSchema),
  ctrl.updateFeedbackStatus
);
router.get("/system-logs", ctrl.listSystemLogs);
router.get("/system/health", ctrl.systemHealth);
router.get("/system/jobs", ctrl.systemJobs);
router.post("/system/jobs/:name/run", requireRoles("SUPER_ADMIN"), ctrl.runSystemJob);
router.post("/fx/refresh", requireRoles("SUPER_ADMIN"), fxCtrl.refreshRates);
router.put("/fx/rates", requireRoles("SUPER_ADMIN"), validate(manualRatesSchema), fxCtrl.setManualRates);

export default router;
