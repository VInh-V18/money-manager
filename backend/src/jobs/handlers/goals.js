/** Job muc tieu tiet kiem: qua han / sap dat */
import { Op } from "sequelize";
import { createNotification } from "../../services/notificationService.js";
import { FinancialGoal } from "../../models/index.js";
import { addDays, formatDate, today } from "../../utils/date.js";
import { hasNotificationSince, mapLimit, USER_CONCURRENCY } from "./shared.js";

/**
 * Job 6: Cập nhật goal OVERDUE + thông báo sắp đạt — 00:30 mỗi ngày
 */
export const goalStatusJob = async () => {
  const todayStr = formatDate(today());

  const [[overdueCount], nearGoals] = await Promise.all([
    // (bang khac nhau: an toan song song)
    FinancialGoal.update(
      { status: "overdue" },
      {
        where: {
          status: "active",
          targetDate: { [Op.lt]: todayStr, [Op.ne]: null },
        },
      },
    ),
    FinancialGoal.findAll({
      where: { status: "active", targetDate: { [Op.ne]: null } },
      attributes: ["id", "userId", "name", "targetAmount", "currentAmount"],
    }),
  ]);

  let notified = 0;
  const since = addDays(today(), -30);
  await mapLimit(nearGoals, USER_CONCURRENCY, async (g) => {
    const pct = Number(g.targetAmount) > 0 ? (Number(g.currentAmount) / Number(g.targetAmount)) * 100 : 0;
    if (pct >= 90 && pct < 100 && !(await hasNotificationSince(g.userId, "goal_progress", "goal", g.id, since))) {
      await createNotification(g.userId, {
        type: "goal_progress",
        severity: "success",
        title: "Mục tiêu sắp đạt!",
        message: `"${g.name}" đã đạt ${Math.round(pct)}% — sắp hoàn thành!`,
        relatedEntity: { entityType: "goal", entityId: g.id },
      });
      notified++;
    }
  });

  return { markedOverdue: overdueCount, notified };
};
