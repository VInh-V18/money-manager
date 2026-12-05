import { asyncHandler } from "../utils/asyncHandler.js";
import { ok } from "../utils/response.js";
import { pushConfig, removeSubscription, saveSubscription, sendPushToUser } from "../services/pushService.js";

export const config = asyncHandler(async (req, res) => ok(res, pushConfig()));

export const subscribe = asyncHandler(async (req, res) =>
  ok(res, await saveSubscription(req.user.id, req.body, { userAgent: req.headers["user-agent"] }), "Đã bật thông báo đẩy trên thiết bị này")
);

export const unsubscribe = asyncHandler(async (req, res) =>
  ok(res, await removeSubscription(req.user.id, req.body.endpoint), "Đã tắt thông báo đẩy trên thiết bị này")
);

export const test = asyncHandler(async (req, res) => {
  const result = await sendPushToUser(req.user.id, {
    title: "Money Manager",
    body: "Thông báo thử: thiết bị này đã nhận được thông báo đẩy.",
    url: "/notifications",
    tag: "push-test",
  });
  return ok(res, result, result.sent ? `Đã gửi tới ${result.sent} thiết bị` : "Chưa có thiết bị nào nhận được");
});
