import express from "express";
import rateLimit from "express-rate-limit";
import * as ctrl from "../controllers/accountController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { scheduleDeletionSchema } from "../validations/accountValidation.js";

const router = express.Router();
router.use(protectedRoute);

const skip = () => process.env.NODE_ENV === "test";
const exportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  skip,
  keyGenerator: (req) => `export:${req.user.id}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Tải dữ liệu quá nhiều lần, thử lại sau 1 giờ" },
});
const deletionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  skip,
  keyGenerator: (req) => `del:${req.user.id}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Thử quá nhiều lần, đợi 15 phút" },
});

router.get("/export", exportLimiter, ctrl.exportData);
router.get("/deletion", ctrl.deletionStatus);
router.post("/deletion", deletionLimiter, validate(scheduleDeletionSchema), ctrl.scheduleDeletion);
router.delete("/deletion", ctrl.cancelDeletion);

export default router;
