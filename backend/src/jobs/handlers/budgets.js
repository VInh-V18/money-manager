/** Job ngan sach: canh bao sap het / vuot han muc, chuyen phan du sang ky moi */
import { calculateBudgetsSummary, performBudgetRollover } from "../../services/budgetService.js";
import { createNotification } from "../../services/notificationService.js";
import { Budget } from "../../models/index.js";
import { logger } from "../../utils/logger.js";
import { hasNotificationSince, mapLimit, startOfDay, USER_CONCURRENCY } from "./shared.js";

/**
 * Job 2: Cảnh báo ngân sách — 09:00 mỗi ngày
 * Tối ưu: lấy tất cả budget active, gom theo userId, batch notify
 */
export const budgetWarningJob = async () => {
  // Lấy danh sách userId có budget active — 1 query
  const userIds = await Budget.findAll({
    where: { isActive: true },
    attributes: ["userId"],
    group: ["userId"],
    raw: true,
  }).then((rows) => rows.map((r) => r.userId));

  let total = 0;
  let failures = 0;
  // Xử lý theo lô user (giới hạn song song); mỗi ngân sách chỉ báo 1 lần mỗi kỳ cho mỗi mức
  await mapLimit(userIds, USER_CONCURRENCY, async (uid) => {
    try {
      const items = await calculateBudgetsSummary(uid);
      for (const b of items) {
        const level = b.isExceeded ? "budget_exceeded" : b.isWarning ? "budget_warning" : null;
        if (!level) continue;
        const since = startOfDay(b.periodFrom);
        if (await hasNotificationSince(uid, level, "budget", b.id, since)) continue;
        // da bao vuot trong ky thi khong bao "sap het" nua
        if (level === "budget_warning" && (await hasNotificationSince(uid, "budget_exceeded", "budget", b.id, since)))
          continue;
        if (b.isExceeded) {
          await createNotification(uid, {
            type: "budget_exceeded",
            severity: "danger",
            title: "Vượt ngân sách!",
            message: `Ngân sách "${b.name}" đã chi ${Math.round(b.usedPercent)}% (vượt ${Math.round(b.spent - b.limit).toLocaleString("vi-VN")}đ)`,
            relatedEntity: { entityType: "budget", entityId: b.id },
          });
          total++;
        } else if (b.isWarning) {
          await createNotification(uid, {
            type: "budget_warning",
            severity: "warning",
            title: "Sắp hết ngân sách",
            message: `Ngân sách "${b.name}" đã dùng ${Math.round(b.usedPercent)}%`,
            relatedEntity: { entityType: "budget", entityId: b.id },
          });
          total++;
        }
      }
    } catch (err) {
      failures++;
      logger.error(`[JOB] Lỗi cảnh báo ngân sách userId=${uid}: ${err.message}`, { stack: err.stack });
    }
  });
  return { users: userIds.length, notified: total, failures };
};

/**
 * Job 7: Budget rollover — 00:01 mỗi ngày (xử lý ngân sách bắt đầu kỳ mới hôm nay)
 */
export const budgetRolloverJob = async () => {
  const result = await performBudgetRollover();
  return { processed: result.processedCount };
};
