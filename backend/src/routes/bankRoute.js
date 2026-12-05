import express from "express";
import rateLimit from "express-rate-limit";
import * as ctrl from "../controllers/bankController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import {
  bankEventsQuerySchema,
  bankWebhookBodySchema,
  createBankConnectionSchema,
  updateBankConnectionSchema,
} from "../validations/bankValidation.js";

const skip = () => process.env.NODE_ENV === "test";

/** Webhook cong khai (xac thuc bang token bi mat) - SePay/Casso goi tu may chu cua ho */
export const bankWebhookRouter = express.Router();
const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  skip,
  // theo token (moi ket noi 1 xo), khong theo IP: SePay/Casso dung chung IP cho moi khach hang
  keyGenerator: (req) => `wh:${String(ctrl.tokenFrom(req) || "none").slice(-24)}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Quá nhiều yêu cầu webhook" },
});
bankWebhookRouter.post("/:provider/:token", webhookLimiter, validate(bankWebhookBodySchema), ctrl.webhook);
bankWebhookRouter.post("/:provider", webhookLimiter, validate(bankWebhookBodySchema), ctrl.webhook);

/** Quan ly ket noi (dang nhap) */
export const bankConnectionRouter = express.Router();
bankConnectionRouter.use(protectedRoute);
const writeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  skip,
  keyGenerator: (req) => `bank:${req.user.id}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Thao tác quá nhiều, thử lại sau" },
});
bankConnectionRouter.get("/", ctrl.list);
bankConnectionRouter.post("/", writeLimiter, validate(createBankConnectionSchema), ctrl.create);
bankConnectionRouter.put("/:id", validate(updateBankConnectionSchema), ctrl.update);
bankConnectionRouter.post("/:id/rotate-token", writeLimiter, ctrl.rotate);
bankConnectionRouter.delete("/:id", ctrl.remove);
bankConnectionRouter.get("/:id/events", validate(bankEventsQuerySchema, "query"), ctrl.events);
bankConnectionRouter.post("/:id/events/:eventId/retry", ctrl.retry);
