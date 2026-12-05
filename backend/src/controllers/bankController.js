import { asyncHandler } from "../utils/asyncHandler.js";
import { created, ok } from "../utils/response.js";
import env from "../config/env.js";
import * as bank from "../services/bankWebhookService.js";

const baseUrl = (req) => env.API_PUBLIC_URL || `${req.protocol}://${req.get("host")}`;

/**
 * Token webhook: trong URL (/:provider/:token) hoac header - SePay "Authorization: Apikey <token>",
 * Casso v1 "secure-token: <token>", hoac "X-Webhook-Token".
 */
export const tokenFrom = (req) => {
  if (req.params.token) return req.params.token;
  const auth = String(req.headers.authorization || "");
  const m = auth.match(/^(?:apikey|bearer)\s+(\S+)$/i);
  if (m) return m[1];
  return req.headers["secure-token"] || req.headers["x-webhook-token"] || null;
};

export const webhook = asyncHandler(async (req, res) => {
  const result = await bank.handleWebhook(req.params.provider, String(tokenFrom(req) || ""), req.body);
  // SePay coi la da nhan khi tra { success: true } + 200; Casso chi can 200
  return res.status(200).json({ success: true, error: 0, ...result });
});

export const list = asyncHandler(async (req, res) => ok(res, { connections: await bank.listConnections(req.user.id) }));

export const create = asyncHandler(async (req, res) =>
  created(res, await bank.createConnection(req.user.id, req.body, { baseUrl: baseUrl(req) }), "Đã tạo kết nối — dán URL webhook vào SePay/Casso")
);

export const update = asyncHandler(async (req, res) =>
  ok(res, { connection: await bank.updateConnection(req.user.id, Number(req.params.id), req.body) }, "Đã lưu kết nối")
);

export const rotate = asyncHandler(async (req, res) =>
  ok(res, await bank.rotateToken(req.user.id, Number(req.params.id), { baseUrl: baseUrl(req) }), "Đã đổi URL webhook — cập nhật lại bên SePay/Casso")
);

export const remove = asyncHandler(async (req, res) => ok(res, await bank.deleteConnection(req.user.id, Number(req.params.id)), "Đã xoá kết nối"));

export const events = asyncHandler(async (req, res) =>
  ok(res, { events: await bank.listEvents(req.user.id, Number(req.params.id), req.query) })
);

export const retry = asyncHandler(async (req, res) => {
  const result = await bank.retryEvent(req.user.id, Number(req.params.eventId));
  const message = { imported: "Đã ghi giao dịch", matched: "Đã liên kết với giao dịch nhập tay", ignored: "Tài khoản vẫn chưa gắn ví", failed: "Vẫn chưa ghi được" }[result.status];
  return ok(res, result, message);
});
