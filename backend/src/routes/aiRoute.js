/**
 * Route /api/ai: tro ly AI - chat (thuong / stream), phan loai, ghi chep bang loi noi / anh hoa don,
 * de xuat hanh dong cho xac nhan, bo nho dai han, phan tich chi tieu. Can dang nhap; cac lenh goi LLM co gioi han rieng.
 */

import express from "express";
import * as ctrl from "../controllers/aiController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { MINUTE, byUserOrIp, createRateLimiter } from "../middlewares/rateLimiters.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { uploadImage } from "../middlewares/uploadMiddleware.js";
import {
  aiChatSchema,
  aiTextSchema,
  aiClassifySchema,
  aiActionListSchema,
  aiSpendingTotalSchema,
  aiMemorySchema,
} from "../validations/aiValidation.js";

const router = express.Router();

const aiLimiter = createRateLimiter({
  name: "ai",
  windowMs: MINUTE,
  limit: 12,
  key: byUserOrIp,
  message: "AI đang nhận quá nhiều yêu cầu, vui lòng thử lại sau",
});

router.use(protectedRoute);

// Trang thai AI (da cau hinh, model)
router.get("/status", ctrl.status);
// Boi canh tai chinh tom tat
router.get("/context", ctrl.context);
// Hoi tro ly AI (tra loi mot lan)
router.post("/chat", aiLimiter, validate(aiChatSchema), ctrl.chat);
// Hoi tro ly AI (stream SSE)
router.post("/chat/stream", aiLimiter, validate(aiChatSchema), ctrl.chatStream);

// ===== Hanh dong AI de xuat =====
// De xuat AI dang cho xac nhan
router.get("/actions", validate(aiActionListSchema, "query"), ctrl.listPendingActions);
// Xac nhan de xuat AI (moi ghi du lieu)
router.post("/actions/:id/confirm", ctrl.confirmPendingAction);
// Huy de xuat AI
router.post("/actions/:id/cancel", ctrl.cancelPendingAction);
// Goi y danh muc cho mo ta
router.post("/classify", validate(aiClassifySchema), ctrl.classify);
// Tach cau tu nhien thanh giao dich
router.post("/natural-transaction", aiLimiter, validate(aiTextSchema), ctrl.naturalTransaction);
// Cau noi/go nhanh → the nhap giao dich
router.post("/drafts/text", aiLimiter, validate(aiTextSchema), ctrl.draftText);
// Dieu tro ly da ghi nho
router.get("/memories", ctrl.getMemories);
// Them dieu can ghi nho
router.post("/memories", validate(aiMemorySchema), ctrl.createMemory);
// Xoa toan bo bo nho AI
router.delete("/memories", ctrl.removeAllMemories);
// Xoa mot muc ghi nho
router.delete("/memories/:id", ctrl.removeMemory);
// Anh hoa don → the nhap giao dich
router.post("/drafts/receipt", aiLimiter, uploadImage.single("receipt"), ctrl.draftReceipt);
// Tong chi trong khoang
router.get("/spending-total", validate(aiSpendingTotalSchema, "query"), ctrl.spendingTotal);
// Phan tich thang
router.get("/monthly-analysis", aiLimiter, ctrl.monthlyAnalysis);
// Goi y tiet kiem
router.get("/savings", aiLimiter, ctrl.savings);
// Bao cao AI
router.get("/report", aiLimiter, ctrl.report);
// Tom tat tuan
router.get("/weekly-digest", aiLimiter, ctrl.weekly);
// Khoan chi bat thuong
router.get("/anomaly", aiLimiter, ctrl.anomaly);

// ===== Chat Sessions =====
// Danh sach phien chat
router.get("/sessions", ctrl.listSessions);
// Noi dung phien chat
router.get("/sessions/:id", ctrl.getSession);
// Xoa phien chat
router.delete("/sessions/:id", ctrl.deleteSession);

export default router;
