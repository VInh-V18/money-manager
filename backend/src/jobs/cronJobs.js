/**
 * Lich job nen. Them job moi:
 *   1. Viet ham xu ly trong jobs/handlers/<linh-vuc>.js (idempotent: chay lai khong gui trung)
 *   2. Dang ky vao JOBS duoi day (ten, lich cron theo APP_TIMEZONE, maxAgeHours de canh bao im lang)
 * Moi lan chay di qua runMonitoredJob: khoa (1 instance), ghi job_runs, loi -> Sentry + bao admin.
 */
import cron from "node-cron";
import { purgeScheduledAccounts } from "../services/accountService.js";
import { snapshotAllUsers } from "../services/netWorthService.js";
import { ExchangeRate } from "../models/index.js";
import { formatDate, today } from "../utils/date.js";
import { logger } from "../utils/logger.js";
import { runMonitoredJob } from "./jobRunner.js";
import { isQueueEnabled, startEmailWorker, startJobQueue, stopJobQueue, withTimeout } from "./queue.js";
import { fixedExpenseJob } from "./handlers/fixedExpenses.js";
import { budgetRolloverJob, budgetWarningJob } from "./handlers/budgets.js";
import { goalStatusJob } from "./handlers/goals.js";
import { debtOverdueJob } from "./handlers/debts.js";
import { aiSessionCleanupJob, securityCleanupJob } from "./handlers/maintenance.js";
import { remindLogJob } from "./handlers/reminders.js";
import { fxRatesJob } from "./handlers/fx.js";
import { cashflowAlertJob } from "./handlers/cashflow.js";
import { reportEmailJob } from "./handlers/reports.js";
import { TZ } from "./handlers/shared.js";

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

/** Tim job theo ten (null neu khong co) */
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

/** Dung moi lich (node-cron va BullMQ) khi tat server */
export const stopScheduler = async () => {
  stopCronJobs();
  await stopJobQueue();
};

// Cac lich node-cron dang chay (giu lai de dung khi tat server)
const scheduledTasks = [];

/**
 * Khởi tạo tất cả cron job (node-cron, gio theo APP_TIMEZONE).
 * Moi lan chay: khoa MySQL (1 instance), ghi job_runs, loi -> Sentry + bao admin.
 */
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

// ham xu ly tung job: test / script goi truc tiep
export { withJobLock } from "./jobRunner.js";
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
  reportEmailJob,
};
