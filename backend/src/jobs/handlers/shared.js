/** Tien ich dung chung cho cac job nen */
import env from "../../config/env.js";
import { Op } from "sequelize";
import { Notification } from "../../models/index.js";
import { jsonFieldEquals } from "../../utils/sqlJson.js";

export const TZ = env.APP_TIMEZONE;  // mui gio dung cho lich cron
export const USER_CONCURRENCY = 5;  // so nguoi dung xu ly song song trong 1 job

/** Chay `fn` cho tung phan tu, toi da `limit` viec cung luc (khong lam can pool DB) */
export const mapLimit = async (items, limit, fn) => {
  const results = new Array(items.length);
  let next = 0;
  // Moi "worker" lan luot nhan phan tu tiep theo cho toi khi het (toi da `limit` worker chay cung luc)
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
};

/** Da co thong bao cung loai cho cung doi tuong ke tu `since` chua (chong spam moi ngay) */
export const hasNotificationSince = async (userId, type, entityType, entityId, since) =>
  (await Notification.count({
    where: {
      userId,
      type,
      createdAt: { [Op.gte]: since },
      [Op.and]: [
        jsonFieldEquals("relatedEntity", "entityType", entityType),
        jsonFieldEquals("relatedEntity", "entityId", entityId),
      ],
    },
  })) > 0;

/** "YYYY-MM-DD" -> Date luc 00:00 gio dia phuong */
export const startOfDay = (dateStr) => new Date(`${dateStr}T00:00:00`);
