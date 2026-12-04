/**
 * Tat bao cao email qua link trong thu (khong can dang nhap, xac thuc bang token ky rieng).
 * GET: trang xac nhan (trinh quet link cua mail khong tu tat ho nguoi dung)
 * POST: tat ngay - dung cho nut tren trang va "one-click unsubscribe" (RFC 8058) cua Gmail/Yahoo.
 * Mount TRUOC cors(): form POST tu chinh trang nay co Origin la domain API.
 */
import express from "express";
import rateLimit from "express-rate-limit";
import { NotificationPreference } from "../models/index.js";
import { escapeHtml } from "../services/mailService.js";
import { verifyUnsubscribeToken } from "../utils/jwt.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const router = express.Router();
router.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
  })
);

const page = (title, message, extra = "") => `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:48px 16px;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;">
<div style="max-width:420px;margin:0 auto;background:#fff;border-radius:14px;padding:28px;text-align:center;">
<div style="font-size:13px;color:#6b7280;">Money Manager</div>
<h1 style="font-size:20px;margin:8px 0 12px;">${escapeHtml(title)}</h1>
<p style="color:#4b5563;line-height:1.6;margin:0;">${escapeHtml(message)}</p>${extra}
</div></body></html>`;

const invalid = (res) =>
  res
    .status(400)
    .type("html")
    .send(page("Liên kết không hợp lệ", "Liên kết đã hết hạn hoặc không đúng. Bạn có thể tắt báo cáo trong Cài đặt → Thông báo của ứng dụng."));

const readToken = (req) => {
  try {
    return verifyUnsubscribeToken(req.query.token);
  } catch {
    return null;
  }
};

router.get("/", (req, res) => {
  if (!readToken(req)) return invalid(res);
  const action = `?token=${encodeURIComponent(String(req.query.token))}`;
  const form = `<form method="post" action="${escapeHtml(action)}" style="margin-top:20px;">
<button type="submit" style="background:#4f46e5;color:#fff;border:0;border-radius:8px;padding:12px 22px;font-size:15px;font-weight:600;cursor:pointer;">Tắt báo cáo qua email</button></form>`;
  return res
    .type("html")
    .send(page("Tắt báo cáo tài chính qua email?", "Bạn sẽ không nhận báo cáo tuần/tháng nữa. Có thể bật lại bất cứ lúc nào trong Cài đặt.", form));
});

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const payload = readToken(req);
    if (!payload) return invalid(res);
    await NotificationPreference.update({ reportEmailFrequency: "off" }, { where: { userId: payload.id } });
    return res.type("html").send(page("Đã tắt báo cáo qua email", "Bạn có thể bật lại trong Cài đặt → Thông báo."));
  })
);

export default router;
