/**
 * Chay job nen co giam sat: khoa de chi 1 instance chay 1 job tai 1 thoi diem, ghi lich su vao bang job_runs
 * (trang thai, thoi gian, tom tat), loi thi gui Sentry va canh bao admin (trong app + email ALERT_EMAILS).
 * Trang quan tri doc tinh trang tung job tu day (getJobsHealth).
 */

import os from "node:os";
import { Op } from "sequelize";
import env from "../config/env.js";
import { JobRun, User, sequelize } from "../models/index.js";
import { createNotification } from "../services/notificationService.js";
import { sendNotificationEmail } from "../services/mailService.js";
import { captureException } from "../observability/sentry.js";
import { logger } from "../utils/logger.js";
import { runWithContext } from "../utils/requestContext.js";

const INSTANCE = `${process.env.RENDER_INSTANCE_ID || os.hostname()}:${process.pid}`;
/** Khong gui lai canh bao cho cung 1 job trong khoang nay (tranh spam moi gio) */
export const ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000;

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
  if (!ran) logger.info(`[JOB] Bỏ qua ${name}: instance khác đang chạy`);
  return ran;
};

const ALERT_ROLES = ["SUPER_ADMIN", "ADMIN"];

/**
 * Bao cho admin (thong bao trong app + email ALERT_EMAILS neu co) khi job loi.
 * Chong spam: moi job toi da 1 canh bao / ALERT_COOLDOWN_MS.
 */
export const alertJobProblem = async (run, message) => {
  const since = new Date(Date.now() - ALERT_COOLDOWN_MS);
  const recent = await JobRun.count({
    where: { jobName: run.jobName, alerted: true, startedAt: { [Op.gte]: since }, id: { [Op.ne]: run.id } },
  });
  if (recent > 0) return false;
  await run.update({ alerted: true });

  const title = `Job nền "${run.jobName}" ${run.status === "partial" ? "lỗi một phần" : "thất bại"}`;
  const text = `${message}`.slice(0, 500);
  const admins = await User.findAll({ where: { role: { [Op.in]: ALERT_ROLES } }, attributes: ["id"] });
  for (const admin of admins) {
    await createNotification(admin.id, {
      type: "system",
      severity: "danger",
      title,
      message: `${text} (lần chạy #${run.id})`,
      relatedEntity: { entityType: "job_run", entityId: run.id },
    }).catch((err) => logger.warn(`[JOB] Không tạo được thông báo cho admin ${admin.id}: ${err.message}`));
  }
  for (const to of env.ALERT_EMAILS) {
    await sendNotificationEmail({ to, title, message: text, severity: "danger" }).catch((err) =>
      logger.warn(`[JOB] Không gửi được email cảnh báo tới ${to}: ${err.message}`)
    );
  }
  return true;
};

/**
 * Chay 1 job co giam sat: khoa (1 instance), ghi job_runs, log co jobName,
 * loi -> Sentry + canh bao admin. Handler tra ve object tom tat; neu co
 * `failures > 0` (loi tung user nhung job van chay xong) -> trang thai "partial".
 * Khong bao gio nem loi (an toan de goi tu cron).
 *
 * @param {string} name
 * @param {() => Promise<object|void>} handler
 * @param {{ trigger?: string }} [options]
 * @returns {Promise<{ ran: boolean, status: string, runId?: number, summary?: object, error?: string }>}
 */
export const runMonitoredJob = (name, handler, { trigger = "schedule" } = {}) =>
  runWithContext({ jobName: name }, async () => {
    const outcome = { ran: false, status: "skipped" };
    try {
      await withJobLock(name, async () => {
        outcome.ran = true;
        const startedAt = new Date();
        const run = await JobRun.create({ jobName: name, status: "running", trigger, startedAt, instance: INSTANCE });
        outcome.runId = run.id;
        logger.info(`[JOB] Bắt đầu ${name}`);
        try {
          const summary = (await handler()) || {};
          const status = Number(summary.failures) > 0 ? "partial" : "success";
          await run.update({ status, summary, finishedAt: new Date(), durationMs: Date.now() - startedAt.getTime() });
          Object.assign(outcome, { status, summary });
          logger.info(`[JOB] Xong ${name} (${status}) sau ${Date.now() - startedAt.getTime()}ms`, { summary });
          if (status === "partial") {
            await alertJobProblem(run, `${summary.failures} mục xử lý lỗi. Xem log job "${name}" để biết chi tiết.`);
          }
        } catch (err) {
          const durationMs = Date.now() - startedAt.getTime();
          await run.update({
            status: "failed",
            finishedAt: new Date(),
            durationMs,
            error: String(err?.stack || err?.message || err).slice(0, 4000),
          });
          Object.assign(outcome, { status: "failed", error: err?.message });
          logger.error(`[JOB] ${name} thất bại: ${err?.message}`, { stack: err?.stack });
          captureException(err, { tags: { job: name, trigger } });
          await alertJobProblem(run, err?.message || "Lỗi không xác định");
        }
      });
    } catch (err) {
      // khong lay duoc khoa / khong ghi duoc job_runs (DB sap) -> chi log + Sentry
      Object.assign(outcome, { status: "failed", error: err?.message });
      logger.error(`[JOB] Không chạy được ${name}: ${err?.message}`, { stack: err?.stack });
      captureException(err, { tags: { job: name, trigger, stage: "lock" } });
    }
    return outcome;
  });

/** Lan chay gan nhat + lan thanh cong gan nhat cua moi job (cho trang admin / readiness) */
export const getJobsHealth = async (jobs, now = new Date()) => {
  const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  return Promise.all(
    jobs.map(async (job) => {
      const [lastRun, lastSuccess, failures24h] = await Promise.all([
        JobRun.findOne({ where: { jobName: job.name }, order: [["startedAt", "DESC"]] }),
        JobRun.findOne({
          where: { jobName: job.name, status: { [Op.in]: ["success", "partial"] } },
          order: [["startedAt", "DESC"]],
        }),
        JobRun.count({ where: { jobName: job.name, status: "failed", startedAt: { [Op.gte]: since24h } } }),
      ]);
      const lastSuccessAt = lastSuccess?.startedAt || null;
      // "im lang": khong co lan thanh cong nao trong 2x chu ky (vd instance ngu)
      const stale =
        lastSuccessAt !== null && now.getTime() - new Date(lastSuccessAt).getTime() > job.maxAgeHours * 3600 * 1000;
      return {
        name: job.name,
        description: job.description,
        schedule: job.schedule,
        lastRun: lastRun
          ? {
              id: lastRun.id,
              status: lastRun.status,
              startedAt: lastRun.startedAt,
              durationMs: lastRun.durationMs,
              summary: lastRun.summary,
              error: lastRun.error ? String(lastRun.error).split("\n")[0] : null,
            }
          : null,
        lastSuccessAt,
        failures24h,
        stale,
        healthy: !stale && lastRun?.status !== "failed",
      };
    })
  );
};
