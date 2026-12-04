import express from "express";
import rateLimit from "express-rate-limit";
import * as ctrl from "../controllers/reportController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { uploadCsv, uploadJson } from "../middlewares/uploadMiddleware.js";

const router = express.Router();
router.use(protectedRoute);

// xem truoc / gui thu bao cao email: co the goi AI + SMTP -> gioi han theo nguoi dung
const emailReportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `u:${req.user.id}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Bạn đã xem/gửi thử báo cáo quá nhiều lần, hãy thử lại sau 1 giờ" },
});

router.get("/overview", ctrl.overview);
router.get("/range", ctrl.rangeReport);
router.get("/daily-stats", ctrl.dailyStats);
router.get("/weekly-stats", ctrl.weeklyStats);
router.get("/compare-months", ctrl.compareMonths);
router.get("/forecast", ctrl.forecast);
router.get("/cashflow-forecast", ctrl.cashflowForecast);
router.get("/preset-ranges", ctrl.presetRanges);
router.get("/email/preview", emailReportLimiter, ctrl.emailReportPreview);
router.post("/email/send-test", emailReportLimiter, ctrl.emailReportSendTest);

router.get("/export/excel", ctrl.exportExcel);
router.get("/export/csv", ctrl.exportCsv);
router.get("/export/pdf", ctrl.exportPdf);
router.get("/export/backup-json", ctrl.exportBackupJson);
router.post("/import/transactions-csv", uploadCsv.single("csv"), ctrl.importTransactionsCsv);
router.post("/import/backup-json", uploadJson.single("backup"), ctrl.restoreBackupJson);

export default router;
