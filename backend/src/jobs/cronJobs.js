import cron from "node-cron";
import env from "../config/env.js";
import { Op } from "sequelize";
import { generateDueFixedExpenses } from "../services/fixedExpenseService.js";
import { calculateBudgetsSummary, performBudgetRollover } from "../services/budgetService.js";
import { createNotification } from "../services/notificationService.js";
import {
  AiChatSession,
  AiPendingAction,
  Budget,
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

/**
 * Dam bao moi job chi chay tren 1 instance tai 1 thoi diem (nhieu instance Render,
 * hoac lan chay truoc chua xong). Dung MySQL GET_LOCK tren 1 ket noi giu suot job.
 * @returns {Promise<boolean>} false neu instance khac dang giu khoa
 */
export const withJobLock = async (name, fn) => {
  const lockName = `money_manager:cron:${name}`;
  let ran = false;
  await sequelize.transaction(async (t) => {
    const [[row]] = await sequelize.query("SELECT GET_LOCK(:lockName, 0) AS acquired", {
      replacements: { lockName },
      transaction: t,
    });
    if (Number(row.acquired) !== 1) return;
    try {
      ran = true;
      await fn();
    } finally {
      await sequelize.query("SELECT RELEASE_LOCK(:lockName)", { replacements: { lockName }, transaction: t });
    }
  });
  if (!ran) logger.info(`[CRON] Bỏ qua ${name}: instance khác đang chạy`);
  return ran;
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
  logger.info("[CRON] Bắt đầu: chi cố định đến hạn");
  try {
    const result = await generateDueFixedExpenses();
    logger.info(
      `[CRON] Xong: ${result.generated} giao dịch tạo mới, ${result.warned} cảnh báo, ${result.scanned} tổng quét`,
    );
  } catch (err) {
    logger.error("[CRON] Lỗi job chi cố định:", err);
  }
};

/**
 * Job 2: Cảnh báo ngân sách — 09:00 mỗi ngày
 * Tối ưu: lấy tất cả budget active, gom theo userId, batch notify
 */
const budgetWarningJob = async () => {
  logger.info("[CRON] Bắt đầu: cảnh báo ngân sách");
  try {
    // Lấy danh sách userId có budget active — 1 query
    const userIds = await Budget.findAll({
      where: { isActive: true },
      attributes: ["userId"],
      group: ["userId"],
      raw: true,
    }).then((rows) => rows.map((r) => r.userId));

    let total = 0;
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
        logger.error(`[CRON] Lỗi cảnh báo ngân sách userId=${uid}:`, err);
      }
    });
    logger.info(`[CRON] Xong: tạo ${total} thông báo ngân sách`);
  } catch (err) {
    logger.error("[CRON] Lỗi job ngân sách:", err);
  }
};

/**
 * Job 3: Cập nhật trạng thái nợ quá hạn — 01:00 mỗi ngày
 */
const remainingOf = (d) => Math.max(0, Number(d.amount) - Number(d.paidAmount || 0));

const debtOverdueJob = async () => {
  logger.info("[CRON] Bắt đầu: cập nhật nợ quá hạn");
  try {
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

    logger.info(`[CRON] Xong: ${updatedCount} nợ → quá hạn, ${notified} thông báo nợ`);
  } catch (err) {
    logger.error("[CRON] Lỗi job nợ:", err);
  }
};

/**
 * Job 4: Dọn dẹp OTP / session hết hạn — 02:00 mỗi ngày
 */
const securityCleanupJob = async () => {
  logger.info("[CRON] Bắt đầu: dọn dẹp bảo mật");
  try {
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
    const [expiredActions] = await AiPendingAction.update(
      { status: "expired", resolvedAt: now },
      { where: { status: "pending", expiresAt: { [Op.lt]: now } } },
    );

    logger.info(
      `[CRON] Xong: xóa ${deletedOtp} OTP, thu hồi ${revokedSessions} session hết hạn, ${orphanReceipts} ảnh hóa đơn mồ côi, ${expiredActions} đề xuất AI hết hạn`,
    );
  } catch (err) {
    logger.error("[CRON] Lỗi job dọn dẹp bảo mật:", err);
  }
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
  logger.info("[CRON] Bắt đầu: nhắc nhập giao dịch");
  try {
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
    logger.info(`[CRON] Xong: tạo ${total} nhắc nhập giao dịch`);
  } catch (err) {
    logger.error("[CRON] Lỗi job nhắc nhập giao dịch:", err);
  }
};

/**
 * Job 6: Cập nhật goal OVERDUE + thông báo sắp đạt — 00:30 mỗi ngày
 */
const goalStatusJob = async () => {
  logger.info("[CRON] Bắt đầu: cập nhật trạng thái mục tiêu");
  try {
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

    logger.info(`[CRON] Xong: ${overdueCount} mục tiêu → quá hạn, ${notified} thông báo gần đạt`);
  } catch (err) {
    logger.error("[CRON] Lỗi job mục tiêu:", err);
  }
};

/**
 * Job 7: Budget rollover — 00:01 mỗi ngày (xử lý ngân sách bắt đầu kỳ mới hôm nay)
 */
const budgetRolloverJob = async () => {
  logger.info("[CRON] Bắt đầu: ngân sách rollover");
  try {
    const result = await performBudgetRollover();
    logger.info(`[CRON] Xong: rollover ${result.processedCount} ngân sách`);
  } catch (err) {
    logger.error("[CRON] Lỗi job budget rollover:", err);
  }
};

/**
 * Job 8: Dọn dẹp phiên chat AI cũ (> 90 ngày) — 03:00 ngày 1 mỗi tháng
 */
const aiSessionCleanupJob = async () => {
  logger.info("[CRON] Bắt đầu: dọn dẹp phiên chat AI cũ");
  try {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 90);
    const deleted = await AiChatSession.destroy({
      where: { updatedAt: { [Op.lt]: cutoff } },
    });
    await AiPendingAction.destroy({ where: { updatedAt: { [Op.lt]: cutoff }, status: { [Op.ne]: "pending" } } });
    logger.info(`[CRON] Xong: xóa ${deleted} phiên chat AI cũ hơn 90 ngày`);
  } catch (err) {
    logger.error("[CRON] Lỗi job dọn dẹp AI session:", err);
  }
};

/**
 * Khởi tạo tất cả cron job
 */
export const initCronJobs = () => {
  // moi job boc trong khoa MySQL -> chay nhieu instance van chi 1 instance thuc thi
  const locked = (name, job) => () =>
    withJobLock(name, job).catch((err) => logger.error(`[CRON] Lỗi khóa job ${name}:`, err));
  cron.schedule("5 0 * * *", locked("fixed_expense", fixedExpenseJob), { timezone: TZ });
  cron.schedule("0 9 * * *", locked("budget_warning", budgetWarningJob), { timezone: TZ });
  cron.schedule("0 1 * * *", locked("debt_overdue", debtOverdueJob), { timezone: TZ });
  cron.schedule("0 2 * * *", locked("security_cleanup", securityCleanupJob), { timezone: TZ });
  cron.schedule("0 * * * *", locked("remind_log", remindLogJob), { timezone: TZ });
  cron.schedule("30 0 * * *", locked("goal_status", goalStatusJob), { timezone: TZ });
  cron.schedule("1 0 * * *", locked("budget_rollover", budgetRolloverJob), { timezone: TZ }); // moi ngay: tuan/thang/nam
  cron.schedule("0 3 1 * *", locked("ai_session_cleanup", aiSessionCleanupJob), { timezone: TZ });

  logger.info("✓ Cron jobs đã khởi tạo (8 jobs)");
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
};
