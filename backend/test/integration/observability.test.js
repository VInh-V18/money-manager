/**
 * Kiem thu tich hop (API + MySQL that): Request ID & log co ngu canh, Health / readiness, Giam sat job nen.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/observability.test.js
 */

import { describe, it, expect, afterAll, beforeAll, vi } from "vitest";
import Transport from "winston-transport";
import { api, createUser } from "../helpers/factory.js";
import { sequelize, JobRun, Notification, Wallet } from "../../src/models/index.js";
import { logger } from "../../src/utils/logger.js";
import { initSentry, resetSentryForTesting } from "../../src/observability/sentry.js";
import { runMonitoredJob, ALERT_COOLDOWN_MS } from "../../src/jobs/jobRunner.js";
import { JOBS } from "../../src/jobs/cronJobs.js";
import { escapeHtml } from "../../src/utils/text.js";

class MemoryTransport extends Transport {
  constructor() {
    super({ level: "debug" });
    this.entries = [];
  }
  log(info, callback) {
    this.entries.push(info);
    callback();
  }
}

const sentryEvents = [];
const memory = new MemoryTransport();

beforeAll(async () => {
  const Sentry = await import("@sentry/node");
  await initSentry({
    dsn: "https://public@o0.ingest.sentry.io/0",
    transport: (options) =>
      Sentry.createTransport(options, async (request) => {
        sentryEvents.push(String(request.body));
        return { statusCode: 200 };
      }),
  });
  logger.add(memory);
});

afterAll(async () => {
  logger.remove(memory);
  await resetSentryForTesting();
  await sequelize.close();
});

const flushSentry = async () => {
  const Sentry = await import("@sentry/node");
  await Sentry.flush(2000);
};

describe("Request ID & log có ngữ cảnh", () => {
  it("mỗi response có X-Request-Id; id hợp lệ từ proxy được giữ nguyên, id rác bị thay", async () => {
    const fresh = await api().get("/api").expect(200);
    expect(fresh.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);

    const kept = await api().get("/api").set("X-Request-Id", "nginx-abc12345").expect(200);
    expect(kept.headers["x-request-id"]).toBe("nginx-abc12345");

    const replaced = await api().get("/api").set("X-Request-Id", "bad id with spaces <script>").expect(200);
    expect(replaced.headers["x-request-id"]).not.toContain(" ");
  });

  it("lỗi 500: trả requestId cho client, log và Sentry đều mang cùng requestId + userId", async () => {
    const { user, auth } = await createUser();
    const spy = vi.spyOn(Wallet, "findAll").mockRejectedValueOnce(new Error("boom-db"));
    const res = await api().get("/api/wallets").set(auth).set("X-Request-Id", "req-observe-0001");
    spy.mockRestore();

    expect(res.status).toBe(500);
    expect(res.body.requestId).toBe("req-observe-0001");
    expect(res.body.message).not.toContain("boom-db"); // khong lo loi noi bo

    const line = memory.entries.find((e) => e.level === "error" && String(e.message).includes("boom-db"));
    expect(line).toBeTruthy();
    expect(line.requestId).toBe("req-observe-0001");
    expect(line.userId).toBe(user.id);

    await flushSentry();
    const event = sentryEvents.find((body) => body.includes("boom-db"));
    expect(event).toBeTruthy();
    expect(event).toContain("req-observe-0001");
    expect(event).toContain(`"id":"${user.id}"`);
  });

  it("JSON body lỗi cú pháp -> 400 chứ không phải 500", async () => {
    const res = await api().post("/api/auth/signin").set("Content-Type", "application/json").send("{bad json");
    expect(res.status).toBe(400);
  });

  it("escapeHtml chặn chèn HTML vào email thông báo", () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });
});

describe("Health / readiness", () => {
  it("liveness nhẹ, readiness kiểm tra DB + migration (redis chưa cấu hình -> skipped)", async () => {
    const live = await api().get("/api/health").expect(200);
    expect(live.body.data.status).toBe("ok");

    const ready = await api().get("/api/health/ready");
    expect([200]).toContain(ready.status);
    expect(ready.body.data.checks.database).toBe("ok");
    expect(ready.body.data.checks.migrations).toBe("ok");
    expect(ready.body.data.checks.redis).toBe("skipped");
    // ban cong khai khong lo chi tiet loi / ten job
    expect(JSON.stringify(ready.body)).not.toContain("latencyMs");
  });

  it("DB lỗi -> readiness 503", async () => {
    const spy = vi.spyOn(sequelize, "query").mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
    const res = await api().get("/api/health/ready");
    spy.mockRestore();
    expect(res.status).toBe(503);
    expect(res.body.data.status).toBe("down");
  });
});

describe("Giám sát job nền", () => {
  it("job thành công ghi job_runs kèm tóm tắt; lỗi từng phần -> partial", async () => {
    const ok = await runMonitoredJob("test_ok_job", async () => ({ processed: 3 }));
    expect(ok).toMatchObject({ ran: true, status: "success", summary: { processed: 3 } });
    const row = await JobRun.findByPk(ok.runId);
    expect(row.status).toBe("success");
    expect(row.durationMs).toBeGreaterThanOrEqual(0);

    const partial = await runMonitoredJob("test_partial_job", async () => ({ processed: 5, failures: 2 }));
    expect(partial.status).toBe("partial");
  });

  it("job lỗi: ghi failed + stack, báo admin 1 lần trong thời gian chờ, gửi Sentry có tag job", async () => {
    const { user: admin } = await createUser({ role: "SUPER_ADMIN" });
    const name = `test_fail_${Date.now()}`;
    const failing = async () => {
      throw new Error("job-exploded");
    };
    const first = await runMonitoredJob(name, failing);
    expect(first.status).toBe("failed");
    const row = await JobRun.findByPk(first.runId);
    expect(row.error).toContain("job-exploded");
    expect(row.alerted).toBe(true);

    const second = await runMonitoredJob(name, failing);
    expect((await JobRun.findByPk(second.runId)).alerted).toBe(false); // trong cooldown -> khong bao lai
    expect(ALERT_COOLDOWN_MS).toBeGreaterThan(0);

    const notes = await Notification.findAll({ where: { userId: admin.id, type: "system" } });
    expect(notes.filter((n) => n.title.includes(name))).toHaveLength(1);

    await flushSentry();
    const event = sentryEvents.find((body) => body.includes("job-exploded"));
    expect(event).toContain(name);

    // log trong job mang ten job
    const line = memory.entries.find((e) => String(e.message).includes("job-exploded"));
    expect(line.job).toBe(name);
  });

  it("job đang chạy ở nơi khác (đã giữ khóa) -> bỏ qua, không ghi lần chạy", async () => {
    const name = `test_locked_${Date.now()}`;
    const t = await sequelize.transaction();
    await sequelize.query("SELECT GET_LOCK(:n, 0)", { replacements: { n: `money_manager:cron:${name}` }, transaction: t });
    const res = await runMonitoredJob(name, async () => ({}));
    await sequelize.query("SELECT RELEASE_LOCK(:n)", { replacements: { n: `money_manager:cron:${name}` }, transaction: t });
    await t.commit();
    expect(res).toMatchObject({ ran: false, status: "skipped" });
    expect(await JobRun.count({ where: { jobName: name } })).toBe(0);
  });

  it("admin xem tình trạng job; chỉ SUPER_ADMIN được bấm chạy ngay", async () => {
    const { auth: adminAuth } = await createUser({ role: "ADMIN" });
    const { auth: superAuth } = await createUser({ role: "SUPER_ADMIN" });
    const { auth: userAuth } = await createUser();

    await api().get("/api/admin/system/jobs").set(userAuth).expect(403);
    const list = await api().get("/api/admin/system/jobs").set(adminAuth).expect(200);
    expect(list.body.data.jobs.map((j) => j.name)).toEqual(JOBS.map((j) => j.name));

    await api().post("/api/admin/system/jobs/goal_status/run").set(adminAuth).expect(403);
    const run = await api().post("/api/admin/system/jobs/goal_status/run").set(superAuth).expect(200);
    expect(run.body.data.status).toBe("success");
    await api().post("/api/admin/system/jobs/khong_ton_tai/run").set(superAuth).expect(404);

    const health = await api().get("/api/admin/system/health").set(adminAuth).expect(200);
    expect(health.body.data.checks.database.ok).toBe(true);
    const goal = health.body.data.checks.jobs.items?.find((j) => j.name === "goal_status");
    expect(goal?.lastRun?.status ?? "success").toBe("success");
  });
});
