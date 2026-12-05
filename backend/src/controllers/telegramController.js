import { asyncHandler } from "../utils/asyncHandler.js";
import { ok } from "../utils/response.js";
import env from "../config/env.js";
import { safeEqual } from "../utils/tokenHash.js";
import * as bot from "../services/telegram/telegramBot.js";

export const status = asyncHandler(async (req, res) => ok(res, await bot.telegramStatus(req.user.id)));
export const link = asyncHandler(async (req, res) => ok(res, await bot.createLinkCode(req.user.id), "Mở Telegram và bấm Start để hoàn tất"));
export const update = asyncHandler(async (req, res) => ok(res, await bot.updateTelegramSettings(req.user.id, req.body), "Đã lưu"));
export const unlink = asyncHandler(async (req, res) => ok(res, await bot.unlinkTelegram(req.user.id), "Đã ngắt kết nối Telegram"));

/** Xac thuc header secret (dat qua setWebhook) TRUOC moi buoc doc / kiem tra noi dung */
export const verifyWebhookSecret = (req, res, next) => {
  if (!bot.telegramEnabled()) return res.status(404).json({ ok: false });
  const secret = req.get("x-telegram-bot-api-secret-token") || "";
  if (!safeEqual(secret, env.TELEGRAM_WEBHOOK_SECRET)) return res.status(401).json({ ok: false });
  return next();
};

/** Luon tra 200 cho update hop le (Telegram gui lai neu loi -> tranh xu ly lap) */
export const webhook = asyncHandler(async (req, res) => {
  await bot.handleUpdate(req.body);
  return res.status(200).json({ ok: true });
});
