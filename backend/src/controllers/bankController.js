/**
 * Xu ly request dong bo ngan hang (SePay / Casso): quan ly ket noi (/api/bank-connections) va nhan webhook
 * bien dong so du (/api/bank-webhooks). Logic nam o services/bankWebhookService.js.
 */

import { asyncHandler } from "../utils/asyncHandler.js";
import { created, ok } from "../utils/response.js";
import env from "../config/env.js";
import * as bank from "../services/bankWebhookService.js";

/** Dia chi API cong khai de ghep URL webhook tra cho nguoi dung dan vao SePay / Casso */
const baseUrl = (req) => env.API_PUBLIC_URL || `${req.protocol}://${req.get("host")}`;

/**
 * Token webhook: trong URL (/:provider/:token) hoac header - SePay "Authorization: Apikey <token>",
 * Casso v1 "secure-token: <token>", hoac "X-Webhook-Token".
 */
export const tokenFrom = (req) => {
  if (req.params.token) return req.params.token;
  const auth = String(req.headers.authorization || "");
  // "Apikey <token>" (SePay) hoac "Bearer <token>"
  const m = auth.match(/^(?:apikey|bearer)\s+(\S+)$/i);
  if (m) return m[1];
  return req.headers["secure-token"] || req.headers["x-webhook-token"] || null;
};

/**
 * POST /api/bank-webhooks/:provider[/:token]: doi tac goi vao khi tai khoan co bien dong (khong can dang nhap,
 * xac thuc bang token bi mat)
 */
/**
 * POST /api/bank-webhooks/:provider/:token: Webhook SePay/Casso (cong khai, xac thuc bang token trong URL)
 * POST /api/bank-webhooks/:provider: Webhook SePay/Casso (token qua header Apikey / secure-token)
 */
export const webhook = asyncHandler(async (req, res) => {
  const result = await bank.handleWebhook(req.params.provider, String(tokenFrom(req) || ""), req.body);
  // SePay coi la da nhan khi tra { success: true } + 200; Casso chi can 200
  return res.status(200).json({ success: true, error: 0, ...result });
});

/** GET /api/bank-connections: Ket noi ngan hang (SePay/Casso) tu ghi giao dich */
export const list = asyncHandler(async (req, res) => ok(res, { connections: await bank.listConnections(req.user.id) }));

/** POST /api/bank-connections: Tao ket noi: tra URL webhook bi mat (chi hien mot lan) */
export const create = asyncHandler(async (req, res) =>
  created(res, await bank.createConnection(req.user.id, req.body, { baseUrl: baseUrl(req) }), "Đã tạo kết nối — dán URL webhook vào SePay/Casso")
);

/** PUT /api/bank-connections/:id: Sua ket noi: vi nhan, gan tai khoan -> vi, tu phan loai, thong bao */
export const update = asyncHandler(async (req, res) =>
  ok(res, { connection: await bank.updateConnection(req.user.id, Number(req.params.id), req.body) }, "Đã lưu kết nối")
);

/** POST /api/bank-connections/:id/rotate-token: Doi URL webhook (URL cu het hieu luc ngay) */
export const rotate = asyncHandler(async (req, res) =>
  ok(res, await bank.rotateToken(req.user.id, Number(req.params.id), { baseUrl: baseUrl(req) }), "Đã đổi URL webhook — cập nhật lại bên SePay/Casso")
);

/** DELETE /api/bank-connections/:id: Xoa ket noi (giu nguyen giao dich da ghi) */
export const remove = asyncHandler(async (req, res) => ok(res, await bank.deleteConnection(req.user.id, Number(req.params.id)), "Đã xoá kết nối"));

/** GET /api/bank-connections/:id/events: Bien dong so du da nhan + trang thai ghi */
export const events = asyncHandler(async (req, res) =>
  ok(res, { events: await bank.listEvents(req.user.id, Number(req.params.id), req.query) })
);

/** POST /api/bank-connections/:id/events/:eventId/retry: Ghi lai bien dong loi / chua gan vi */
export const retry = asyncHandler(async (req, res) => {
  const result = await bank.retryEvent(req.user.id, Number(req.params.eventId));
  // Thong bao theo trang thai moi cua su kien sau khi thu lai
  const message = { imported: "Đã ghi giao dịch", matched: "Đã liên kết với giao dịch nhập tay", ignored: "Tài khoản vẫn chưa gắn ví", failed: "Vẫn chưa ghi được" }[result.status];
  return ok(res, result, message);
});
