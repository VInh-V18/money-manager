/**
 * Route dong bo ngan hang qua SePay / Casso: /api/bank-connections (quan ly ket noi, can dang nhap)
 * va /api/bank-webhooks (doi tac goi vao, xac thuc bang token bi mat trong URL / header).
 */

import express from "express";
import * as ctrl from "../controllers/bankController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { HOUR, MINUTE, byUser, createRateLimiter } from "../middlewares/rateLimiters.js";
import { validate } from "../middlewares/validateMiddleware.js";
import {
  bankEventsQuerySchema,
  bankWebhookBodySchema,
  createBankConnectionSchema,
  updateBankConnectionSchema,
} from "../validations/bankValidation.js";

/** Webhook cong khai (xac thuc bang token bi mat) - SePay/Casso goi tu may chu cua ho */
export const bankWebhookRouter = express.Router();
const webhookLimiter = createRateLimiter({
  name: "bank-webhook",
  windowMs: MINUTE,
  limit: 120,
  // theo token (moi ket noi 1 xo), khong theo IP: SePay/Casso dung chung IP cho moi khach hang
  key: (req) => String(ctrl.tokenFrom(req) || "none").slice(-24),
  message: "Quá nhiều yêu cầu webhook",
});
// Webhook SePay/Casso (cong khai, xac thuc bang token trong URL)
bankWebhookRouter.post("/:provider/:token", webhookLimiter, validate(bankWebhookBodySchema), ctrl.webhook);
// Webhook SePay/Casso (token qua header Apikey / secure-token)
bankWebhookRouter.post("/:provider", webhookLimiter, validate(bankWebhookBodySchema), ctrl.webhook);

/** Quan ly ket noi (dang nhap) */
export const bankConnectionRouter = express.Router();
bankConnectionRouter.use(protectedRoute);
const writeLimiter = createRateLimiter({
  name: "bank-write",
  windowMs: HOUR,
  limit: 30,
  key: byUser,
  message: "Thao tác quá nhiều, thử lại sau",
});
// Ket noi ngan hang (SePay/Casso) tu ghi giao dich
bankConnectionRouter.get("/", ctrl.list);
// Tao ket noi: tra URL webhook bi mat (chi hien mot lan)
bankConnectionRouter.post("/", writeLimiter, validate(createBankConnectionSchema), ctrl.create);
// Sua ket noi: vi nhan, gan tai khoan -> vi, tu phan loai, thong bao
bankConnectionRouter.put("/:id", validate(updateBankConnectionSchema), ctrl.update);
// Doi URL webhook (URL cu het hieu luc ngay)
bankConnectionRouter.post("/:id/rotate-token", writeLimiter, ctrl.rotate);
// Xoa ket noi (giu nguyen giao dich da ghi)
bankConnectionRouter.delete("/:id", ctrl.remove);
// Bien dong so du da nhan + trang thai ghi
bankConnectionRouter.get("/:id/events", validate(bankEventsQuerySchema, "query"), ctrl.events);
// Ghi lai bien dong loi / chua gan vi
bankConnectionRouter.post("/:id/events/:eventId/retry", ctrl.retry);
