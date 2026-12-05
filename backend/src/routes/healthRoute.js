/**
 * Route /api/health: kiem tra may chu con song (/) va san sang phuc vu (/ready: DB, Redis, migration, job).
 * Cong khai, khong ghi access log.
 */

import express from "express";
import env from "../config/env.js";
import { checkReadiness, publicReadiness } from "../services/healthService.js";
import { JOBS } from "../jobs/cronJobs.js";

const router = express.Router();

/** Liveness: tien trinh con song (Render health check / keep-alive). Khong cham DB. */
// Liveness
router.get("/", (req, res) => {
  res.json({
    success: true,
    data: { status: "ok", uptime: process.uptime(), env: env.NODE_ENV, version: env.APP_VERSION },
  });
});

/**
 * Readiness: DB + migration + Redis + job nen. 503 khi khong phuc vu duoc (DB sap,
 * schema chua migrate) de load balancer / uptime monitor bao dong.
 */
// Readiness (DB, Redis)
router.get("/ready", async (req, res, next) => {
  try {
    const report = await checkReadiness({ jobs: JOBS });
    res.status(report.status === "down" ? 503 : 200).json({ success: report.status !== "down", data: publicReadiness(report) });
  } catch (err) {
    next(err);
  }
});

export default router;
