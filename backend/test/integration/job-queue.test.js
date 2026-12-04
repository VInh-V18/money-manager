/**
 * Hang doi BullMQ voi Redis that. Chay khi co REDIS_TEST_URL (CI co service Redis):
 *   REDIS_TEST_URL=redis://127.0.0.1:6379/15 npm test
 */
import { describe, it, expect, afterAll, afterEach, beforeAll } from "vitest";
import IORedis from "ioredis";
import env from "../../src/config/env.js";
import { setTransporterForTesting } from "../../src/config/mail.js";
import { sequelize } from "../../src/models/index.js";
import { EMAIL_RETRY, deliverEmail, getQueueStats, startEmailWorker, startJobQueue, stopJobQueue } from "../../src/jobs/queue.js";
import { JOBS, startScheduler, stopScheduler } from "../../src/jobs/cronJobs.js";
import { sendNotificationEmail } from "../../src/services/mailService.js";

const url = process.env.REDIS_TEST_URL;
const waitFor = async (check, ms = 10_000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("Hết thời gian chờ");
};

describe.skipIf(!url)("Hàng đợi BullMQ (Redis thật)", () => {
  beforeAll(async () => {
    const redis = new IORedis(url);
    await redis.flushdb();
    await redis.quit();
    env.REDIS_URL = url;
    EMAIL_RETRY.backoff.delay = 50;
  });
  afterEach(async () => {
    setTransporterForTesting(null);
    await stopScheduler();
  });
  afterAll(async () => {
    env.REDIS_URL = "";
    EMAIL_RETRY.backoff.delay = 30_000;
    await sequelize.close();
  });

  it("đăng ký lịch theo múi giờ, xoá lịch của job đã bỏ, worker chạy job", async () => {
    const calls = [];
    const runJob = async (name, trigger) => {
      calls.push([name, trigger]);
      return { status: "success", runId: 1 };
    };
    await startJobQueue([{ name: "old_job", schedule: "0 1 * * *" }], runJob, { worker: false });
    const queue = await startJobQueue(
      [
        { name: "job_a", schedule: "*/5 * * * *" },
        { name: "job_b", schedule: "30 8 * * 1" },
      ],
      runJob
    );
    const schedulers = await queue.getJobSchedulers();
    expect(schedulers.map((s) => s.name).sort()).toEqual(["job_a", "job_b"]);
    expect(schedulers.find((s) => s.name === "job_b")).toMatchObject({ pattern: "30 8 * * 1", tz: env.APP_TIMEZONE });

    await queue.add("job_a", { trigger: "manual" });
    await waitFor(() => calls.length > 0);
    expect(calls[0]).toEqual(["job_a", "manual"]);
  });

  it("email thông báo đi qua hàng đợi và tự gửi lại khi SMTP lỗi", async () => {
    const sent = [];
    let failuresLeft = 2;
    setTransporterForTesting({
      sendMail: async (mail) => {
        if (failuresLeft-- > 0) throw new Error("SMTP tạm thời lỗi");
        sent.push(mail);
        return { messageId: "ok" };
      },
    });
    startEmailWorker();
    const out = await sendNotificationEmail({ to: "a@example.com", title: "Ngân sách sắp hết", message: "Đã dùng 90%" });
    expect(out).toMatchObject({ queued: true });
    await waitFor(() => sent.length === 1);
    expect(sent[0]).toMatchObject({ to: "a@example.com", subject: "Ngân sách sắp hết - Money Manager" });
    const stats = await getQueueStats();
    expect(stats.enabled).toBe(true);
    expect(stats.emails.completed).toBeGreaterThanOrEqual(1);
  });

  it("startScheduler dùng BullMQ khi có Redis, đủ lịch cho mọi job", async () => {
    expect(await startScheduler()).toBe("bullmq");
    const stats = await getQueueStats();
    expect(stats.jobs).toBeDefined();
    const redis = new IORedis(url);
    const keys = await redis.keys("mm:jobs:repeat:*");
    await redis.quit();
    expect(keys.length).toBeGreaterThan(0);
    const { Queue } = await import("bullmq");
    const q = new Queue("jobs", { connection: { host: new URL(url).hostname, port: Number(new URL(url).port), db: Number(new URL(url).pathname.slice(1) || 0) }, prefix: "mm" });
    const names = (await q.getJobSchedulers()).map((s) => s.name).sort();
    await q.close();
    expect(names).toEqual(JOBS.map((j) => j.name).sort());
  });

  it("Redis không phản hồi lúc khởi động -> lùi về node-cron", async () => {
    env.REDIS_URL = "redis://127.0.0.1:1/0";
    try {
      const started = Date.now();
      const mode = await Promise.race([startScheduler(), new Promise((r) => setTimeout(() => r("treo"), 25_000))]);
      expect(mode).toBe("cron");
      expect(Date.now() - started).toBeLessThan(20_000);
    } finally {
      env.REDIS_URL = url;
      await stopJobQueue();
    }
  }, 40_000);
});
