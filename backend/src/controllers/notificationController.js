/** Xu ly request /api/notifications: danh sach thong bao (chuong), dem chua doc, danh dau da doc, xoa, cai dat thong bao. */

import { asyncHandler } from "../utils/asyncHandler.js";
import { ok } from "../utils/response.js";
import { Notification } from "../models/index.js";
import {
  getOrCreateNotificationPreference,
  updateNotificationPreference,
} from "../services/notificationService.js";
import { findOwnedOrThrow } from "../services/ownershipService.js";

/** GET /api/notifications/preferences: Cai dat thong bao */
export const getPreferences = asyncHandler(async (req, res) => {
  const preference = await getOrCreateNotificationPreference(req.user.id);
  return ok(res, { preferences: preference });
});

/** PUT /api/notifications/preferences: Cap nhat cai dat thong bao (ke ca email bao cao) */
export const updatePreferences = asyncHandler(async (req, res) => {
  const preference = await updateNotificationPreference(req.user.id, req.body);
  return ok(res, { preferences: preference }, "Đã cập nhật cài đặt thông báo");
});

/** GET /api/notifications: Danh sach thong bao */
export const listNotifications = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const onlyUnread = req.query.unread === "true";

  const where = { userId: req.user.id };
  if (onlyUnread) where.isRead = false;

  const { rows, count } = await Notification.findAndCountAll({
    where,
    order: [["createdAt", "DESC"]],
    limit,
    offset: (page - 1) * limit,
  });

  const unreadCount = await Notification.count({
    where: { userId: req.user.id, isRead: false },
  });

  return ok(res, {
    items: rows,
    pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) },
    unreadCount,
  });
});

/** GET /api/notifications/unread-count: So thong bao chua doc */
export const getUnreadCount = asyncHandler(async (req, res) => {
  const count = await Notification.count({
    where: { userId: req.user.id, isRead: false },
  });
  return ok(res, { unreadCount: count });
});

/** PUT /api/notifications/:id/read: Danh dau da doc */
export const markRead = asyncHandler(async (req, res) => {
  const n = await findOwnedOrThrow(Notification, req.params.id, req.user.id);
  await n.update({ isRead: true, readAt: new Date() });
  return ok(res, { notification: n });
});

/** PUT /api/notifications/mark-all-read: Danh dau tat ca da doc */
export const markAllRead = asyncHandler(async (req, res) => {
  await Notification.update(
    { isRead: true, readAt: new Date() },
    { where: { userId: req.user.id, isRead: false } }
  );
  return ok(res, null, "Đã đánh dấu tất cả đã đọc");
});

/** DELETE /api/notifications/:id: Xoa thong bao */
export const deleteNotification = asyncHandler(async (req, res) => {
  const n = await findOwnedOrThrow(Notification, req.params.id, req.user.id);
  await n.destroy();
  return ok(res, null, "Đã xóa thông báo");
});

/** DELETE /api/notifications/read-all: Xoa moi thong bao da doc */
export const deleteAllRead = asyncHandler(async (req, res) => {
  const cnt = await Notification.destroy({
    where: { userId: req.user.id, isRead: true },
  });
  return ok(res, { deleted: cnt }, `Đã xóa ${cnt} thông báo đã đọc`);
});
