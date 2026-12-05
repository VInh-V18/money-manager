/** Job email bao cao tuan / thang (gui bu neu lo lich, moi ky 1 lan / nguoi) */
import { Op } from "sequelize";
import { NotificationPreference, User } from "../../models/index.js";
import { formatDate, today } from "../../utils/date.js";
import { logger } from "../../utils/logger.js";
import { getTransporter } from "../../config/mail.js";
import { reportPeriod, sendReportEmail } from "../../services/emailReportService.js";
import { mapLimit, startOfDay } from "./shared.js";

/**
 * Job 11/12: Bao cao email dinh ky (AI nhan xet). Chay moi sang nhung chi gui trong khung
 * 3 ngay dau tuan (bao cao tuan truoc) / 5 ngay dau thang (bao cao thang truoc):
 * hom truoc SMTP loi thi hom sau tu gui bu. lastWeeklyReportAt/lastMonthlyReportAt luu NGAY CUOI
 * ky da gui -> khong bao gio gui trung 1 ky.
 */
const REPORT_WINDOW_DAYS = { weekly: 3, monthly: 5 };
const REPORT_CONCURRENCY = 3; // moi nguoi 1 luot goi AI + SMTP

/**
 * Job gui bao cao email (tuan / thang): chay moi ngay, chi gui trong vai ngay dau sau khi ky ket thuc
 * (bu cho ngay may chu tat), moi nguoi 1 lan / ky (luu ngay cuoi ky da gui).
 */
export const reportEmailJob = (period) => async (refDate = today()) => {
  const range = reportPeriod(period, refDate);
  const daysSinceEnd = Math.round((startOfDay(formatDate(refDate)) - startOfDay(range.to)) / 86_400_000);
  if (daysSinceEnd > REPORT_WINDOW_DAYS[period]) return { users: 0, sent: 0, note: "ngoài khung gửi" };
  if (!getTransporter()) return { users: 0, sent: 0, note: "SMTP chưa cấu hình" };

  const field = period === "weekly" ? "lastWeeklyReportAt" : "lastMonthlyReportAt";
  const prefs = await NotificationPreference.findAll({
    where: {
      reportEmailFrequency: { [Op.in]: [period, "both"] },
      [Op.or]: [{ [field]: null }, { [field]: { [Op.lt]: range.to } }],
    },
    include: [{ model: User, attributes: [], where: { isVerified: true }, required: true }],
    attributes: ["id", "userId"],
  });
  let sent = 0;
  let skipped = 0;
  let failures = 0;
  await mapLimit(prefs, REPORT_CONCURRENCY, async (pref) => {
    try {
      const out = await sendReportEmail(pref.userId, period, { refDate });
      // ky khong co giao dich cung danh dau da xu ly -> khong thu lai moi ngay
      await NotificationPreference.update({ [field]: range.to }, { where: { id: pref.id } });
      if (out.sent) sent++;
      else skipped++;
    } catch (err) {
      failures++;
      logger.error(`[JOB] Lỗi gửi báo cáo ${period} userId=${pref.userId}: ${err.message}`, { stack: err.stack });
    }
  });
  return { users: prefs.length, sent, skipped, failures, period: `${range.from}..${range.to}` };
};
