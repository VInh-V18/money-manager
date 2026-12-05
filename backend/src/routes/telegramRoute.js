/**
 * Route bot Telegram: /api/telegram (lien ket tai khoan, cai dat - can dang nhap)
 * va /api/telegram/webhook (Telegram goi vao khi co tin nhan).
 */

import express from "express";
import * as ctrl from "../controllers/telegramController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { HOUR, MINUTE, byUser, createRateLimiter } from "../middlewares/rateLimiters.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { telegramUpdateSchema, updateTelegramSchema } from "../validations/telegramValidation.js";

/** POST /api/telegram/webhook - Telegram goi (xac thuc bang secret_token) */
export const telegramWebhookRouter = express.Router();
// Webhook bot Telegram (xac thuc bang secret_token)
telegramWebhookRouter.post(
  "/",
  // 1 bot -> 1 nguon goi (may chu Telegram): dem chung, chan ngap khi lo secret
  createRateLimiter({ name: "telegram-webhook", windowMs: MINUTE, limit: 600, key: () => "all" }),
  ctrl.verifyWebhookSecret,
  validate(telegramUpdateSchema),
  ctrl.webhook
);

/** Quan ly lien ket (dang nhap) */
export const telegramRouter = express.Router();
telegramRouter.use(protectedRoute);
const linkLimiter = createRateLimiter({
  name: "telegram-link",
  windowMs: HOUR,
  limit: 20,
  key: byUser,
  message: "Tạo mã kết nối quá nhiều lần, thử lại sau",
});
// Trang thai lien ket bot Telegram
telegramRouter.get("/", ctrl.status);
// Tao deep link t.me (ma dung 1 lan, 10 phut) de lien ket chat
telegramRouter.post("/link", linkLimiter, ctrl.link);
// Bat/tat nhan thong bao qua Telegram
telegramRouter.put("/", validate(updateTelegramSchema), ctrl.update);
// Ngat lien ket Telegram
telegramRouter.delete("/", ctrl.unlink);
