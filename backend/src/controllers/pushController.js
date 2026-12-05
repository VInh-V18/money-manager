/**
 * Xu ly request /api/push: dang ky / huy thiet bi nhan thong bao day va gui thong bao thu.
 * Logic gui (Web Push / FCM) nam o services/pushService.js.
 */

import { asyncHandler } from "../utils/asyncHandler.js";
import { ok } from "../utils/response.js";
import { pushConfig, removeSubscription, saveSubscription, sendPushToUser } from "../services/pushService.js";

/** GET /api/push/config: Khoa VAPID cong khai + push nao da bat tren may chu */
export const config = asyncHandler(async (req, res) => ok(res, pushConfig()));

/** POST /api/push/subscriptions: Dang ky thiet bi nhan thong bao day (Web Push / FCM) */
export const subscribe = asyncHandler(async (req, res) =>
  ok(res, await saveSubscription(req.user.id, req.body, { userAgent: req.headers["user-agent"] }), "Đã bật thông báo đẩy trên thiết bị này")
);

/** DELETE /api/push/subscriptions: Huy dang ky thong bao day cua thiet bi */
export const unsubscribe = asyncHandler(async (req, res) =>
  ok(res, await removeSubscription(req.user.id, req.body.endpoint), "Đã tắt thông báo đẩy trên thiết bị này")
);

/** POST /api/push/test: Gui thong bao day thu toi moi thiet bi cua toi */
export const test = asyncHandler(async (req, res) => {
  const result = await sendPushToUser(req.user.id, {
    title: "Money Manager",
    body: "Thông báo thử: thiết bị này đã nhận được thông báo đẩy.",
    url: "/notifications",
    tag: "push-test",
  });
  return ok(res, result, result.sent ? `Đã gửi tới ${result.sent} thiết bị` : "Chưa có thiết bị nào nhận được");
});
