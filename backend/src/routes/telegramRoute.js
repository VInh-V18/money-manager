import express from "express";
import * as ctrl from "../controllers/telegramController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { HOUR, MINUTE, byUser, createRateLimiter } from "../middlewares/rateLimiters.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { telegramUpdateSchema, updateTelegramSchema } from "../validations/telegramValidation.js";

/** POST /api/telegram/webhook - Telegram goi (xac thuc bang secret_token) */
export const telegramWebhookRouter = express.Router();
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
telegramRouter.get("/", ctrl.status);
telegramRouter.post("/link", linkLimiter, ctrl.link);
telegramRouter.put("/", validate(updateTelegramSchema), ctrl.update);
telegramRouter.delete("/", ctrl.unlink);
