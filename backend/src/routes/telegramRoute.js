import express from "express";
import rateLimit from "express-rate-limit";
import * as ctrl from "../controllers/telegramController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { telegramUpdateSchema, updateTelegramSchema } from "../validations/telegramValidation.js";

const skip = () => process.env.NODE_ENV === "test";

/** POST /api/telegram/webhook - Telegram goi (xac thuc bang secret_token) */
export const telegramWebhookRouter = express.Router();
telegramWebhookRouter.post(
  "/",
  rateLimit({ windowMs: 60 * 1000, max: 600, skip, standardHeaders: true, legacyHeaders: false, keyGenerator: () => "telegram" }),
  ctrl.verifyWebhookSecret,
  validate(telegramUpdateSchema),
  ctrl.webhook
);

/** Quan ly lien ket (dang nhap) */
export const telegramRouter = express.Router();
telegramRouter.use(protectedRoute);
const linkLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  skip,
  keyGenerator: (req) => `tg-link:${req.user.id}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Tạo mã kết nối quá nhiều lần, thử lại sau" },
});
telegramRouter.get("/", ctrl.status);
telegramRouter.post("/link", linkLimiter, ctrl.link);
telegramRouter.put("/", validate(updateTelegramSchema), ctrl.update);
telegramRouter.delete("/", ctrl.unlink);
