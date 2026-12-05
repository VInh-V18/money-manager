// @ts-check
/**
 * Hang doi BullMQ - bat khi co REDIS_URL (JOB_QUEUE=auto, mac dinh); JOB_QUEUE=cron de tat.
 *  - "jobs": lich lap luu trong Redis (job scheduler) -> chay nhieu instance van chi 1 lan
 *    moi lich, lich con nguyen qua cac lan deploy; worker goi runMonitoredJob nhu node-cron
 *    (job_runs, canh bao admin, khoa MySQL).
 *  - "emails": email thong bao gui bat dong bo, SMTP loi thi tu thu lai 5 lan (backoff mu).
 * Khong co Redis -> node-cron + gui email truc tiep (hanh vi cu).
 */
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import env from "../config/env.js";
import { getTransporter } from "../config/mail.js";
import { logger } from "../utils/logger.js";

const PREFIX = "mm";
export const EMAIL_RETRY = { attempts: 5, backoff: { type: "exponential", delay: 30_000 } };

/**
 * Lenh BullMQ cho vo han khi Redis mat ket noi -> moi cho goi tu request/khoi dong deu co han
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {string} label
 * @returns {Promise<T>}
 */
export const withTimeout = (promise, ms, label) =>
  Promise.race([
    promise,
    new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error(`${label} quá ${ms}ms (Redis không phản hồi?)`)), ms);
      timer.unref?.();
    }),
  ]);

/** @type {{ connections: Redis[], queues: Record<string, Queue>, workers: Worker[] }} */
const state = { connections: [], queues: {}, workers: [] };

/** Dung hang doi BullMQ khi co Redis va khong ep dung node-cron (JOB_QUEUE=cron) */
export const isQueueEnabled = () => Boolean(env.REDIS_URL) && env.JOB_QUEUE !== "cron";

/** Mo 1 ket noi Redis rieng cho BullMQ (queue va worker khong dung chung ket noi cache) */
const connect = () => {
  // BullMQ can maxRetriesPerRequest=null cho lenh chan (BRPOPLPUSH...) cua worker
  const conn = new Redis(String(env.REDIS_URL), { maxRetriesPerRequest: null });
  conn.on("error", (err) => logger.warn(`[QUEUE] Redis lỗi: ${err.message}`));
  state.connections.push(conn);
  return conn;
};

/** @param {string} name @param {import("bullmq").DefaultJobOptions} [defaultJobOptions] */
const getQueue = (name, defaultJobOptions) => {
  if (!state.queues[name]) state.queues[name] = new Queue(name, { connection: connect(), prefix: PREFIX, defaultJobOptions });
  return state.queues[name];
};

/**
 * Dang ky lich cho moi job (upsert: doi lich trong code -> Redis cap nhat theo), xoa lich
 * cua job da bo, va chay worker.
 * @param {Array<{ name: string, schedule: string }>} jobs
 * @param {(name: string, trigger: string) => Promise<{ status: string, runId?: number } | null>} runJob
 * @param {{ worker?: boolean }} [options]
 */
export const startJobQueue = async (jobs, runJob, { worker = true } = {}) => {
  const queue = getQueue("jobs", { removeOnComplete: 200, removeOnFail: 500 });
  const names = new Set(jobs.map((j) => j.name));
  for (const job of jobs) {
    await queue.upsertJobScheduler(job.name, { pattern: job.schedule, tz: env.APP_TIMEZONE }, { name: job.name, data: { trigger: "schedule" } });
  }
  for (const scheduler of await queue.getJobSchedulers()) {
    const id = scheduler.id || scheduler.key;
    if (!names.has(scheduler.name) && id) await queue.removeJobScheduler(id);
  }
  if (worker) {
    const w = new Worker(
      "jobs",
      async (job) => {
        const outcome = await runJob(job.name, job.data?.trigger || "queue");
        if (!outcome) throw new Error(`Không có job "${job.name}"`);
        return { status: outcome.status, runId: outcome.runId ?? null };
      },
      { connection: connect(), prefix: PREFIX, concurrency: 2 }
    );
    w.on("failed", (job, err) => logger.error(`[QUEUE] Job ${job?.name} lỗi: ${err.message}`));
    state.workers.push(w);
  }
  logger.info(`✓ Hàng đợi BullMQ: ${jobs.length} lịch job${worker ? " + worker" : ""}`);
  return queue;
};

/** Worker gui email (chi chay tren instance co chay job nen) */
export const startEmailWorker = () => {
  const w = new Worker(
    "emails",
    async (job) => {
      const transporter = getTransporter();
      if (!transporter) return { skipped: "smtp_not_configured" };
      const info = await transporter.sendMail(job.data);
      return { messageId: info?.messageId || null };
    },
    { connection: connect(), prefix: PREFIX, concurrency: 3 }
  );
  w.on("failed", (job, err) =>
    logger.warn(`[QUEUE] Gửi email lỗi (lần ${job?.attemptsMade}/${EMAIL_RETRY.attempts}): ${err.message}`)
  );
  state.workers.push(w);
  return w;
};

/**
 * Gui email thong bao: co hang doi -> dua vao hang doi (tu thu lai), khong thi gui ngay.
 * Redis loi khi them vao hang doi -> gui ngay (khong lam mat thu).
 */
/** @param {import("nodemailer").SendMailOptions} mail */
export const deliverEmail = async (mail) => {
  if (isQueueEnabled()) {
    try {
      const job = await withTimeout(
        getQueue("emails").add("send", mail, { ...EMAIL_RETRY, removeOnComplete: 500, removeOnFail: 1000 }),
        5000,
        "Thêm email vào hàng đợi"
      );
      return { queued: true, jobId: job.id };
    } catch (err) {
      logger.warn(`[QUEUE] Không đưa được email vào hàng đợi, gửi trực tiếp: ${/** @type {Error} */ (err).message}`);
    }
  }
  const transporter = getTransporter();
  if (!transporter) return null;
  return transporter.sendMail(mail);
};

/** So job dang cho / loi de admin theo doi */
export const getQueueStats = async () => {
  if (!isQueueEnabled()) return { enabled: false };
  /** @type {{ enabled: boolean, [queue: string]: unknown }} */
  const stats = { enabled: true };
  for (const name of ["jobs", "emails"]) {
    try {
      stats[name] = await withTimeout(
        getQueue(name).getJobCounts("waiting", "active", "delayed", "failed", "completed"),
        3000,
        "Đọc hàng đợi"
      );
    } catch (err) {
      stats[name] = { error: /** @type {Error} */ (err).message };
    }
  }
  return stats;
};

/** Tat: cho job dang chay xong roi dong ket noi */
export const stopJobQueue = async () => {
  await Promise.allSettled(state.workers.splice(0).map((w) => w.close()));
  await Promise.allSettled(Object.values(state.queues).map((q) => q.close()));
  state.queues = {};
  await Promise.allSettled(state.connections.splice(0).map((c) => c.quit()));
};
