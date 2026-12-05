/** Route /api/account: quyen rieng tu - tai toan bo du lieu (ZIP), hen xoa / huy xoa tai khoan. Can dang nhap. */

import express from "express";
import * as ctrl from "../controllers/accountController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { HOUR, MINUTE, byUser, createRateLimiter } from "../middlewares/rateLimiters.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { scheduleDeletionSchema } from "../validations/accountValidation.js";

const router = express.Router();
router.use(protectedRoute);

const exportLimiter = createRateLimiter({
  name: "account-export",
  windowMs: HOUR,
  limit: 5,
  key: byUser,
  message: "Tải dữ liệu quá nhiều lần, thử lại sau 1 giờ",
});
const deletionLimiter = createRateLimiter({
  name: "account-deletion",
  windowMs: 15 * MINUTE,
  limit: 5,
  key: byUser,
  message: "Thử quá nhiều lần, đợi 15 phút",
});

// Tai toan bo du lieu cua toi (ZIP: backup JSON, CSV, anh hoa don)
router.get("/export", exportLimiter, ctrl.exportData);
// Trang thai yeu cau xoa tai khoan
router.get("/deletion", ctrl.deletionStatus);
// Yeu cau xoa tai khoan (mat khau hoac vua dang nhap lai) — xoa vinh vien sau 7 ngay
router.post("/deletion", deletionLimiter, validate(scheduleDeletionSchema), ctrl.scheduleDeletion);
// Huy yeu cau xoa tai khoan
router.delete("/deletion", ctrl.cancelDeletion);

export default router;
