import express from "express";
import rateLimit from "express-rate-limit";
import * as ctrl from "../controllers/aiController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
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

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 12,
  skip: () => process.env.NODE_ENV === "test",
  keyGenerator: (req) => (req.user ? `u:${req.user.id}` : req.ip),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "AI đang nhận quá nhiều yêu cầu, vui lòng thử lại sau" },
});

router.use(protectedRoute);

router.get("/status", ctrl.status);
router.get("/context", ctrl.context);
router.post("/chat", aiLimiter, validate(aiChatSchema), ctrl.chat);
router.post("/chat/stream", aiLimiter, validate(aiChatSchema), ctrl.chatStream);

// ===== Hanh dong AI de xuat =====
router.get("/actions", validate(aiActionListSchema, "query"), ctrl.listPendingActions);
router.post("/actions/:id/confirm", ctrl.confirmPendingAction);
router.post("/actions/:id/cancel", ctrl.cancelPendingAction);
router.post("/classify", validate(aiClassifySchema), ctrl.classify);
router.post("/natural-transaction", aiLimiter, validate(aiTextSchema), ctrl.naturalTransaction);
router.post("/drafts/text", aiLimiter, validate(aiTextSchema), ctrl.draftText);
router.get("/memories", ctrl.getMemories);
router.post("/memories", validate(aiMemorySchema), ctrl.createMemory);
router.delete("/memories", ctrl.removeAllMemories);
router.delete("/memories/:id", ctrl.removeMemory);
router.post("/drafts/receipt", aiLimiter, uploadImage.single("receipt"), ctrl.draftReceipt);
router.get("/spending-total", validate(aiSpendingTotalSchema, "query"), ctrl.spendingTotal);
router.get("/monthly-analysis", aiLimiter, ctrl.monthlyAnalysis);
router.get("/savings", aiLimiter, ctrl.savings);
router.get("/report", aiLimiter, ctrl.report);
router.get("/weekly-digest", aiLimiter, ctrl.weekly);
router.get("/anomaly", aiLimiter, ctrl.anomaly);

// ===== Chat Sessions =====
router.get("/sessions", ctrl.listSessions);
router.get("/sessions/:id", ctrl.getSession);
router.delete("/sessions/:id", ctrl.deleteSession);

export default router;
