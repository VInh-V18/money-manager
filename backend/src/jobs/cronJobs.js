import cron from "node-cron";
import env from "../config/env.js";
import { Op } from "sequelize";
import { generateDueFixedExpenses } from "../services/fixedExpenseService.js";
import { calculateBudgetsSummary, performBudgetRollover } from "../services/budgetService.js";
import { createNotification } from "../services/notificationService.js";
import { purgeScheduledAccounts } from "../services/accountService.js";
import { snapshotAllUsers } from "../services/netWorthService.js";
import {
  AiChatSession,
  AiPendingAction,
  BankEvent,
  Budget,
  ExchangeRate,
  JobRun,
  Debt,
  FinancialGoal,
  Notification,
  NotificationPreference,
  Otp,
  RefreshToken,
  Transaction,
  User,
  sequelize,
} from "../models/index.js";
import { formatDate, today, addDays } from "../utils/date.js";
import { logger } from "../utils/logger.js";
import { cleanupOrphanReceipts } from "../services/fileService.js";
import { jsonFieldEquals } from "../utils/sqlJson.js";
import { runMonitoredJob, withJobLock } from "./jobRunner.js";
import { backfillBaseAmounts, fetchLatestRates } from "../services/currencyService.js";
import { forecastCashflow } from "../services/cashflowForecastService.js";
import { formatMoney } from "../utils/money.js";
import { cleanupPasskeyChallenges } from "../services/passkeyService.js";
import { getTransporter } from "../config/mail.js";
import { reportPeriod, sendReportEmail } from "../services/emailReportService.js";
import { isQueueEnabled, startEmailWorker, startJobQueue, stopJobQueue, withTimeout } from "./queue.js";

export { withJobLock };

const TZ = env.APP_TIMEZONE;
const USER_CONCURRENCY = 5;

/** Chay `fn` cho tung phan tu, toi da `limit` viec cung luc (khong lam can pool DB) */
export const mapLimit = async (items, limit, fn) => {
  const results = new Array(items.length);
  let next = 0;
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

const startOfDay = (dateStr) => new Date(`${dateStr}T00:00:00`);

/**
 * Job 1: Quét chi cố định đến hạn — 00:05 mỗi ngày
 */
const fixedExpenseJob = async () => {
  const result = await generateDueFixedExpenses();
  return {
    generated: result.generated,
    warned: result.warned,
    scanned: result.scanned,
    failures: Number(result.failed) || 0,
  };
};

/**
 * Job 2: Cảnh báo ngân sách — 09:00 mỗi ngày
 * Tối ưu: lấy tất cả budget active, gom theo userId, batch notify
 */
const budgetWarningJob = async () => {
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
 * Job 3: Cập nhật trạng thái nợ quá hạn — 01:00 mỗi ngày
 */
const remainingOf = (d) => Math.max(0, Number(d.amount) - Number(d.paidAmount || 0));

const debtOverdueJob = async () => {
  const todayStr = formatDate(today());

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

/**
 * Job 4: Dọn dẹp OTP / session hết hạn — 02:00 mỗi ngày
 */
const securityCleanupJob = async () => {
  const now = new Date();
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [deletedOtp, [revokedSessions]] = await Promise.all([
    Otp.destroy({
      where: {
        [Op.or]: [{ expiresAt: { [Op.lt]: now } }, { used: true, createdAt: { [Op.lt]: oneDayAgo } }],
      },
    }),
    RefreshToken.update(
      { revoked: true, revokedAt: now },
      { where: { revoked: false, expiresAt: { [Op.lt]: now } } },
    ),
  ]);

  const orphanReceipts = await cleanupOrphanReceipts(24);
  const expiredPasskeyChallenges = await cleanupPasskeyChallenges();
  const [expiredActions] = await AiPendingAction.update(
    { status: "expired", resolvedAt: now },
    { where: { status: "pending", expiresAt: { [Op.lt]: now } } },
  );

  // bien dong ngan hang da xu ly: giu 180 ngay (giao dich da ghi van con trong so)
  const prunedBankEvents = await BankEvent.destroy({
    where: { createdAt: { [Op.lt]: new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000) } },
  });

  // lich su job: giu 30 ngay
  const prunedJobRuns = await JobRun.destroy({
    where: { startedAt: { [Op.lt]: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000) } },
  });
  return { deletedOtp, revokedSessions, orphanReceipts, expiredActions, prunedJobRuns, expiredPasskeyChallenges, prunedBankEvents };
};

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
  const get = (type) => parts.find((p) => p.type === type)?.value || "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:00` };
};

const remindLogJob = async () => {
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

/**
 * Job 6: Cập nhật goal OVERDUE + thông báo sắp đạt — 00:30 mỗi ngày
 */
const goalStatusJob = async () => {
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

/**
 * Job 7: Budget rollover — 00:01 mỗi ngày (xử lý ngân sách bắt đầu kỳ mới hôm nay)
 */
const budgetRolloverJob = async () => {
  const result = await performBudgetRollover();
  return { processed: result.processedCount };
};

/**
 * Job 8: Dọn dẹp phiên chat AI cũ (> 90 ngày) — 03:00 ngày 1 mỗi tháng
 */
const aiSessionCleanupJob = async () => {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 90);
  const deleted = await AiChatSession.destroy({
    where: { updatedAt: { [Op.lt]: cutoff } },
  });
  await AiPendingAction.destroy({ where: { updatedAt: { [Op.lt]: cutoff }, status: { [Op.ne]: "pending" } } });
  return { deletedSessions: deleted };
};

/**
 * Job 10: Canh bao dong tien - 07:40 moi ngay: du bao 14 ngay, bao truoc neu tong so du
 * sap am hoac vi khong du tien cho khoan tu tru. Moi nguoi toi da 1 canh bao / 7 ngay.
 */
const cashflowAlertJob = async () => {
  const since30 = formatDate(addDays(today(), -30));
  const users = await Transaction.findAll({
    where: { transactionDate: { [Op.gte]: since30 } },
    attributes: ["userId"],
    group: ["userId"],
    raw: true,
  });
  let alerted = 0;
  let failures = 0;
  await mapLimit(users, USER_CONCURRENCY, async ({ userId }) => {
    try {
      if (await hasNotificationSince(userId, "low_balance", "cashflow", 0, addDays(today(), -7))) return;
      const f = await forecastCashflow(userId, { days: 14 });
      const warning = f.walletWarnings[0];
      if (!f.goesNegativeOn && !warning) return;
      const message = f.goesNegativeOn
        ? `Theo dự báo, tổng số dư có thể xuống dưới 0 vào ngày ${f.goesNegativeOn} (thấp nhất ${formatMoney(f.lowest.balance, f.baseCurrency)}). Xem Báo cáo → Dự báo dòng tiền.`
        : `Ví "${warning.walletName}" có thể thiếu ${formatMoney(warning.shortfall, warning.currency)} cho khoản "${warning.label}" ngày ${warning.date}.`;
      await createNotification(userId, {
        type: "low_balance",
        severity: "warning",
        title: "Cảnh báo dòng tiền 2 tuần tới",
        message,
        relatedEntity: { entityType: "cashflow", entityId: 0 },
      });
      alerted++;
    } catch (err) {
      failures++;
      logger.error(`[JOB] Lỗi dự báo dòng tiền userId=${userId}: ${err.message}`, { stack: err.stack });
    }
  });
  return { users: users.length, alerted, failures };
};

/**
 * Job 11/12: Bao cao email dinh ky (AI nhan xet). Chay moi sang nhung chi gui trong khung
 * 3 ngay dau tuan (bao cao tuan truoc) / 5 ngay dau thang (bao cao thang truoc):
 * hom truoc SMTP loi thi hom sau tu gui bu. lastWeeklyReportAt/lastMonthlyReportAt luu NGAY CUOI
 * ky da gui -> khong bao gio gui trung 1 ky.
 */
const REPORT_WINDOW_DAYS = { weekly: 3, monthly: 5 };
const REPORT_CONCURRENCY = 3; // moi nguoi 1 luot goi AI + SMTP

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

/**
 * Job 9: Ty gia - 06:10 moi ngay: lay ty gia moi + quy doi bu giao dich vi ngoai te
 */
const fxRatesJob = async () => {
  const { saved } = await fetchLatestRates();
  const converted = await backfillBaseAmounts();
  return { saved, converted };
};

/**
 * Danh sach job nen (dung chung cho node-cron va hang doi BullMQ).
 * maxAgeHours: qua lau khong co lan chay thanh cong -> coi la "im lang" (canh bao).
 */
export const JOBS = [
  { name: "fixed_expense", schedule: "5 0 * * *", handler: fixedExpenseJob, maxAgeHours: 26, description: "Sinh giao dịch chi cố định đến hạn" },
  { name: "budget_rollover", schedule: "1 0 * * *", handler: budgetRolloverJob, maxAgeHours: 26, description: "Chuyển ngân sách dư sang kỳ mới" },
  { name: "goal_status", schedule: "30 0 * * *", handler: goalStatusJob, maxAgeHours: 26, description: "Cập nhật mục tiêu quá hạn / sắp đạt" },
  { name: "debt_overdue", schedule: "0 1 * * *", handler: debtOverdueJob, maxAgeHours: 26, description: "Đánh dấu và nhắc nợ quá hạn" },
  { name: "security_cleanup", schedule: "0 2 * * *", handler: securityCleanupJob, maxAgeHours: 26, description: "Dọn OTP, phiên hết hạn, file mồ côi" },
  { name: "net_worth_snapshot", schedule: "50 23 * * *", handler: snapshotAllUsers, maxAgeHours: 26, description: "Chốt tài sản ròng của tháng (dòng cuối tháng là giá trị chốt)" },
  { name: "account_purge", schedule: "20 3 * * *", handler: purgeScheduledAccounts, maxAgeHours: 26, description: "Xoá vĩnh viễn tài khoản đã hết 7 ngày chờ" },
  { name: "budget_warning", schedule: "0 9 * * *", handler: budgetWarningJob, maxAgeHours: 26, description: "Cảnh báo ngân sách sắp hết / vượt" },
  { name: "remind_log", schedule: "0 * * * *", handler: remindLogJob, maxAgeHours: 3, description: "Nhắc nhập giao dịch theo giờ người dùng chọn" },
  { name: "ai_session_cleanup", schedule: "0 3 1 * *", handler: aiSessionCleanupJob, maxAgeHours: 24 * 32, description: "Xóa phiên chat AI cũ hơn 90 ngày" },
  { name: "fx_rates", schedule: "10 6 * * *", handler: fxRatesJob, maxAgeHours: 50, description: "Cập nhật tỷ giá, quy đổi bù giao dịch ngoại tệ" },
  { name: "cashflow_alert", schedule: "40 7 * * *", handler: cashflowAlertJob, maxAgeHours: 26, description: "Cảnh báo sớm khi số dư dự báo sắp âm" },
  { name: "weekly_report", schedule: "15 8 * * *", handler: () => reportEmailJob("weekly")(), maxAgeHours: 26, description: "Email báo cáo tuần trước (gửi T2, bù đến T4)" },
  { name: "monthly_report", schedule: "30 8 * * *", handler: () => reportEmailJob("monthly")(), maxAgeHours: 26, description: "Email báo cáo tháng trước (gửi ngày 1, bù đến ngày 5)" },
];

export const findJob = (name) => JOBS.find((job) => job.name === name);

/** Chay ngay 1 job (admin bam "Chạy ngay", worker BullMQ, test) */
export const runJobNow = (name, trigger = "manual") => {
  const job = findJob(name);
  if (!job) return null;
  return runMonitoredJob(job.name, job.handler, { trigger });
};

/**
 * Khoi dong lich job: co Redis -> BullMQ (lich trong Redis, 1 lan / lich du nhieu instance),
 * khong thi node-cron. Redis loi luc khoi dong -> lui ve node-cron, khong bo lo job.
 */
export const startScheduler = async () => {
  if (isQueueEnabled()) {
    try {
      await withTimeout(startJobQueue(JOBS, (name, trigger) => runJobNow(name, trigger)), 15_000, "Khởi động BullMQ");
      startEmailWorker();
      return "bullmq";
    } catch (err) {
      logger.error(`[QUEUE] Không khởi động được BullMQ, dùng node-cron: ${err.message}`);
      await stopJobQueue();
    }
  }
  initCronJobs();
  return "cron";
};

export const stopScheduler = async () => {
  stopCronJobs();
  await stopJobQueue();
};

/**
 * Khởi tạo tất cả cron job (node-cron, gio theo APP_TIMEZONE).
 * Moi lan chay: khoa MySQL (1 instance), ghi job_runs, loi -> Sentry + bao admin.
 */
const scheduledTasks = [];

export const initCronJobs = () => {
  for (const job of JOBS) {
    scheduledTasks.push(
      cron.schedule(job.schedule, () => runMonitoredJob(job.name, job.handler), { timezone: TZ })
    );
  }
  logger.info(`✓ Cron jobs đã khởi tạo (${JOBS.length} jobs)`);
};

/** Khoi dong: chua co ty gia hom nay (deploy moi, instance ngu qua dem) -> lay ngay, khong chan khoi dong */
export const ensureFreshRates = async () => {
  const latest = await ExchangeRate.max("rateDate");
  if (latest && latest >= formatDate(today())) return false;
  void runMonitoredJob("fx_rates", fxRatesJob, { trigger: "startup" });
  return true;
};

/** Dung lich (khi tat server) - job dang chay van duoc chay not */
export const stopCronJobs = () => {
  while (scheduledTasks.length) scheduledTasks.pop().stop();
};

export {
  fixedExpenseJob,
  budgetWarningJob,
  debtOverdueJob,
  securityCleanupJob,
  remindLogJob,
  goalStatusJob,
  budgetRolloverJob,
  aiSessionCleanupJob,
  fxRatesJob,
  cashflowAlertJob,
};
