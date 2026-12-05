/** Job nhac nhap giao dich theo gio nguoi dung chon (gio Viet Nam) */
import { Op } from "sequelize";
import { createNotification } from "../../services/notificationService.js";
import { NotificationPreference, Transaction } from "../../models/index.js";
import { mapLimit, TZ, USER_CONCURRENCY } from "./shared.js";

/**
 * Job 5: Nhắc nhập giao dịch — mỗi giờ
 */
const currentVietnamTime = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  // Lay 1 thanh phan (nam, thang, gio...) cua ngay gio da dinh dang theo mui gio app
  const get = (type) => parts.find((p) => p.type === type)?.value || "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:00` };
};

/** Job moi gio: nhac "hom nay chua ghi chep" cho nguoi chon gio nhac trung gio hien tai va chua duoc nhac hom nay */
export const remindLogJob = async () => {
  const now = currentVietnamTime();
  const prefs = await NotificationPreference.findAll({
    where: {
      remindLogEnabled: true,
      remindLogTime: now.time,
      [Op.or]: [{ lastRemindLogDate: { [Op.ne]: now.date } }, { lastRemindLogDate: { [Op.is]: null } }],
    },
    attributes: ["id", "userId", "lastRemindLogDate"],
  });

  // Đếm giao dịch hôm nay theo từng userId — 1 query group by
  const userIds = prefs.map((p) => p.userId);
  const txCounts = userIds.length
    ? await Transaction.findAll({
        where: { userId: { [Op.in]: userIds }, transactionDate: now.date },
        attributes: ["userId", [Transaction.sequelize.fn("COUNT", Transaction.sequelize.col("id")), "cnt"]],
        group: ["userId"],
        raw: true,
      })
    : [];
  const countMap = Object.fromEntries(txCounts.map((r) => [r.userId, Number(r.cnt)]));

  let total = 0;
  await mapLimit(prefs, USER_CONCURRENCY, async (pref) => {
    if ((countMap[pref.userId] ?? 0) === 0) {
      await createNotification(pref.userId, {
        type: "remind_log",
        severity: "info",
        title: "Nhắc nhập giao dịch",
        message: "Hôm nay bạn chưa nhập giao dịch nào. Hãy cập nhật để báo cáo chính xác hơn.",
      });
      total++;
    }
    await pref.update({ lastRemindLogDate: now.date });
  });
  return { checked: prefs.length, reminded: total };
};
