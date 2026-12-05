/** Job no: danh dau qua han va nhac nguoi dung */
import { Op } from "sequelize";
import { createNotification } from "../../services/notificationService.js";
import { Debt } from "../../models/index.js";
import { formatDate, today } from "../../utils/date.js";
import { mapLimit, USER_CONCURRENCY } from "./shared.js";

/**
 * Job 3: Cập nhật trạng thái nợ quá hạn — 01:00 mỗi ngày
 */
const remainingOf = (d) => Math.max(0, Number(d.amount) - Number(d.paidAmount || 0));

/** Job hang ngay: nhac khoan no sap / da den han, chuyen khoan qua han sang "overdue" */
export const debtOverdueJob = async () => {
  const todayStr = formatDate(today());

  // Moi khoan no nhac toi da 1 lan / ngay (lastDueNotifiedDate)
  const notifyDebt = async (d, { overdue = false } = {}) => {
    if (d.lastDueNotifiedDate === todayStr) return false;
    await createNotification(d.userId, {
      type: "debt_due",
      severity: overdue ? "danger" : "warning",
      title: overdue ? "Khoản nợ quá hạn" : "Khoản nợ đến hạn",
      message:
        d.type === "owed_by_me"
          ? `Bạn cần trả ${d.personName} ${remainingOf(d).toLocaleString("vi-VN")}đ`
          : `${d.personName} cần trả bạn ${remainingOf(d).toLocaleString("vi-VN")}đ`,
      relatedEntity: { entityType: "debt", entityId: d.id },
    });
    await d.update({ lastDueNotifiedDate: todayStr });
    return true;
  };

  // Cập nhật quá hạn TRƯỚC rồi mới truy vấn -> khoản vừa quá hạn được báo ngay hôm nay
  const [updatedCount] = await Debt.update(
    { status: "overdue" },
    { where: { status: "active", dueDate: { [Op.lt]: todayStr, [Op.ne]: null } } },
  );
  const [dueToday, overdueDebts] = await Promise.all([
    Debt.findAll({
      where: {
        status: "active",
        dueDate: todayStr,
        [Op.or]: [{ lastDueNotifiedDate: { [Op.ne]: todayStr } }, { lastDueNotifiedDate: { [Op.is]: null } }],
      },
    }),
    Debt.findAll({
      where: {
        status: "overdue",
        dueDate: { [Op.lt]: todayStr, [Op.ne]: null },
        [Op.or]: [{ lastDueNotifiedDate: { [Op.ne]: todayStr } }, { lastDueNotifiedDate: { [Op.is]: null } }],
      },
    }),
  ]);

  const notifications = await mapLimit(
    [...dueToday.map((d) => [d, false]), ...overdueDebts.map((d) => [d, true])],
    USER_CONCURRENCY,
    ([d, overdue]) => notifyDebt(d, { overdue }),
  );
  const notified = notifications.filter(Boolean).length;

  return { markedOverdue: updatedCount, notified };
};
