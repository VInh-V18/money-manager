/**
 * Diem khoi dong backend (npm start): ket noi DB, chay migration, mo Socket.IO, bat job nen roi mo cong HTTP.
 * Cung xu ly tat em (SIGTERM khi Render deploy ban moi) va loi chua bat (ghi log, gui Sentry, thoat de khoi dong lai).
 */

import path from "path";
import { ensureTelegramWebhook } from "./services/telegram/telegramBot.js";
import fs from "fs";

import env from "./config/env.js";
import { logger } from "./utils/logger.js";
import { connectDB } from "./config/database.js";
import { sequelize, syncModels } from "./models/index.js";
import { initSocket, getIo } from "./utils/socket.js";
import { startScheduler, stopScheduler, ensureFreshRates } from "./jobs/cronJobs.js";
import { createApp, createHttpServer } from "./app.js";
import { initSentry, captureException, flushSentry } from "./observability/sentry.js";
import { closeRedis } from "./libs/redis.js";

// Tao thu muc logs/ neu chua co (logger ghi file khi chay o may)
const logsDir = path.resolve("logs");
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });

const app = createApp();
const httpServer = createHttpServer(app);

// Promise bi tu choi ma khong ai bat: ghi log + Sentry, khong lam sap server
process.on("unhandledRejection", (reason) => {
  logger.error(`[PROCESS] Promise bị từ chối không được xử lý: ${reason?.message || reason}`, {
    stack: reason?.stack,
  });
  captureException(reason, { tags: { source: "unhandledRejection" } });
});

// Loi dong bo khong ai bat: ghi lai roi thoat
process.on("uncaughtException", (err) => {
  logger.error(`[PROCESS] Lỗi không bắt được: ${err.message}`, { stack: err.stack });
  captureException(err, { tags: { source: "uncaughtException" } });
  // trang thai tien trinh khong con tin cay -> thoat de Render/Docker khoi dong lai
  flushSentry(2000).finally(() => process.exit(1));
});

let shuttingDown = false;
/**
 * Tat em: ngung nhan request moi, cho request dang chay xong, dung cron,
 * dong socket/DB/Redis roi moi thoat (Render gui SIGTERM khi deploy ban moi).
 */
const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`[PROCESS] Nhận ${signal}, đang tắt...`);
  // Qua 10s chua tat xong thi buoc thoat (Render chi cho mot khoang ngan)
  const force = setTimeout(() => {
    logger.warn("[PROCESS] Quá 10s, buộc thoát");
    process.exit(1);
  }, 10_000);
  force.unref();
  try {
    // Thu tu: dong socket -> ngung nhan request moi va cho request dang chay -> dung job -> dong DB/Redis -> day loi Sentry
    getIo()?.close();
    await new Promise((resolve) => {
      httpServer.close(() => resolve());
    });
    // dung lich + cho job/email dang xu ly xong truoc khi dong DB
    await stopScheduler();
    await sequelize.close();
    await closeRedis();
    await flushSentry(2000);
  } catch (err) {
    logger.error(`[PROCESS] Lỗi khi tắt: ${err.message}`);
  } finally {
    process.exit(0);
  }
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

/** Trinh tu khoi dong; loi o bat ky buoc nao -> ghi log va thoat (khoi dong lai se thu lai) */
const start = async () => {
  if (await initSentry()) logger.info("✓ Sentry đã bật");
  await connectDB();
  // Tao bang con thieu, chay migration, them index (xem models/schema.js)
  await syncModels({
    alter: env.DB_SYNC_ALTER === "true",
    force: env.DB_SYNC_FORCE === "true",
  });
  initSocket(httpServer);
  // DISABLE_JOBS=true: instance chi phuc vu API (ban sao kiem thu khoi phuc, replica doc...)
  if (env.DISABLE_JOBS) logger.warn("Job nền đang TẮT (DISABLE_JOBS=true)");
  else {
    const mode = await startScheduler();
    logger.info(`Lịch job nền: ${mode === "bullmq" ? "BullMQ (Redis)" : "node-cron"}`);
    ensureFreshRates().catch((err) => logger.warn(`[FX] Không kiểm tra được tỷ giá: ${err.message}`));
    // bot Telegram: dang ky webhook + menu lenh (idempotent, khong chan khoi dong)
    ensureTelegramWebhook()
      .then((done) => done && logger.info("✓ Bot Telegram: đã đăng ký webhook"))
      .catch((err) => logger.warn(`[telegram] Không đăng ký được webhook: ${err.message}`));
  }
  // Mo cong sau cung: chi nhan request khi DB da san sang
  httpServer.listen(env.PORT, () => {
    logger.info(`Server chạy tại http://localhost:${env.PORT} (version ${env.APP_VERSION})`);
    logger.info(`Health check: http://localhost:${env.PORT}/api/health`);
  });
};

start().catch(async (err) => {
  logger.error(`Khởi động server thất bại: ${err.message}`, { stack: err.stack });
  captureException(err, { tags: { source: "startup" } });
  await flushSentry(2000);
  process.exit(1);
});

export default app;
