/**
 * Route /api/reports: bao cao thu chi (tong quan, theo danh muc, xu huong, lich), xuat Excel / PDF / JSON,
 * sao luu - khoi phuc, bao cao email dinh ky. Can dang nhap.
 */

import express from "express";
import * as ctrl from "../controllers/reportController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { HOUR, byUser, createRateLimiter } from "../middlewares/rateLimiters.js";
import { uploadCsv, uploadJson } from "../middlewares/uploadMiddleware.js";

const router = express.Router();
router.use(protectedRoute);

// xem truoc / gui thu bao cao email: co the goi AI + SMTP -> gioi han theo nguoi dung
const emailReportLimiter = createRateLimiter({
  name: "report-email",
  windowMs: HOUR,
  limit: 10,
  key: byUser,
  message: "Bạn đã xem/gửi thử báo cáo quá nhiều lần, hãy thử lại sau 1 giờ",
});

// Tong quan dashboard
router.get("/overview", ctrl.overview);
// Bao cao theo khoang ngay
router.get("/range", ctrl.rangeReport);
// Thu chi theo ngay
router.get("/daily-stats", ctrl.dailyStats);
// Thu chi theo tuan
router.get("/weekly-stats", ctrl.weeklyStats);
// So sanh thang nay voi thang truoc
router.get("/compare-months", ctrl.compareMonths);
// Du bao chi tieu cuoi thang
router.get("/forecast", ctrl.forecast);
// Du bao dong tien 30-90 ngay
router.get("/cashflow-forecast", ctrl.cashflowForecast);
// Cac khoang ngay co san
router.get("/preset-ranges", ctrl.presetRanges);
// Xem truoc email bao cao tuan/thang
router.get("/email/preview", emailReportLimiter, ctrl.emailReportPreview);
// Gui thu email bao cao
router.post("/email/send-test", emailReportLimiter, ctrl.emailReportSendTest);

// Xuat Excel
router.get("/export/excel", ctrl.exportExcel);
// Xuat CSV
router.get("/export/csv", ctrl.exportCsv);
// Xuat PDF
router.get("/export/pdf", ctrl.exportPdf);
// Sao luu toan bo du lieu (JSON)
router.get("/export/backup-json", ctrl.exportBackupJson);
// Nhap giao dich tu CSV
router.post("/import/transactions-csv", uploadCsv.single("csv"), ctrl.importTransactionsCsv);
// Khoi phuc tu ban sao luu JSON
router.post("/import/backup-json", uploadJson.single("backup"), ctrl.restoreBackupJson);

export default router;
