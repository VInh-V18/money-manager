/** Kiem tra suc khoe he thong cho /api/health/ready va trang quan tri: DB, migration, Redis, job nen. */

import env from "../config/env.js";
import { sequelize } from "../models/index.js";
import { migrator } from "../utils/migrator.js";
import { pingRedis, isRedisConfigured } from "../libs/redis.js";
import { getJobsHealth } from "../jobs/jobRunner.js";
import { withTimeout } from "../utils/async.js";

/** Chay 1 phep kiem tra, do thoi gian; loi thi tra { ok: false, error } thay vi nem loi */
const timed = async (fn) => {
  const started = Date.now();
  try {
    const detail = await fn();
    return { ok: true, latencyMs: Date.now() - started, ...(detail || {}) };
  } catch (err) {
    return { ok: false, latencyMs: Date.now() - started, error: err.message };
  }
};

/**
 * Kiem tra san sang phuc vu:
 *  - database: SELECT 1 (bat buoc) -> hong = "down" (503)
 *  - migrations: con migration chua chay = "down" (schema lech code)
 *  - redis: chi la cache -> hong = "degraded"
 *  - jobs: job loi / im lang qua lau = "degraded"
 * @param {{ jobs?: Array<object> }} [options] danh sach job (truyen vao de tranh import vong)
 */
export const checkReadiness = async ({ jobs = [] } = {}) => {
  const database = await timed(() => withTimeout(sequelize.query("SELECT 1"), 3000, "database"));

  const migrations = database.ok
    ? await timed(async () => {
        const pending = await withTimeout(migrator.pending(), 3000, "migrations");
        if (pending.length > 0) throw new Error(`${pending.length} migration chưa chạy`);
        return { pending: 0 };
      })
    : { ok: false, error: "database unavailable" };

  const redis = isRedisConfigured()
    ? await timed(() => withTimeout(pingRedis(), 2000, "redis"))
    : { ok: true, skipped: true };

  let jobsCheck = { ok: true, items: [] };
  if (database.ok && jobs.length) {
    jobsCheck = await timed(async () => {
      const items = await getJobsHealth(jobs);
      const unhealthy = items.filter((job) => !job.healthy).map((job) => job.name);
      if (unhealthy.length) {
        const error = new Error(`Job có vấn đề: ${unhealthy.join(", ")}`);
        error.items = items;
        throw error;
      }
      return { items };
    });
  }

  const down = !database.ok || !migrations.ok;
  const degraded = !redis.ok || !jobsCheck.ok;
  return {
    status: down ? "down" : degraded ? "degraded" : "ok",
    version: env.APP_VERSION,
    uptimeSec: Math.round(process.uptime()),
    checks: { database, migrations, redis, jobs: jobsCheck },
  };
};

/** Ban rut gon cho endpoint cong khai: khong lo ten job / thong bao loi noi bo */
export const publicReadiness = (report) => ({
  status: report.status,
  version: report.version,
  checks: Object.fromEntries(
    Object.entries(report.checks).map(([name, check]) => [name, check.skipped ? "skipped" : check.ok ? "ok" : "fail"])
  ),
});
