/**
 * Xu ly request /api/reports: bao cao thu chi (tong quan, theo khoang ngay, ngay / tuan / thang, du bao), xuat file
 * (Excel, CSV, PDF, JSON sao luu), khoi phuc sao luu, nhap CSV, bao cao email dinh ky.
 * So lieu bao cao duoc cache theo phien ban du lieu cua tung nguoi (services/reportCache.js).
 */

import crypto from "crypto";
import { asyncHandler } from "../utils/asyncHandler.js";
import { forecastCashflow } from "../services/cashflowForecastService.js";
import { ok } from "../utils/response.js";
import { badRequest } from "../utils/errors.js";
import {
  getOverview,
  getReportByRange,
  getDailyStats,
  getWeeklyStats,
  getMonthlyComparison,
  getForecast,
} from "../services/reportService.js";
import {
  exportTransactionsToExcel,
  exportTransactionsToCsv,
  exportReportToPDF,
  exportUserBackupJson,
  restoreUserBackupJson,
  importTransactionsFromCsv,
} from "../services/exportService.js";
import {
  formatDate,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  startOfYear,
  addDays,
  today,
  isValidDateOnly,
  parseDateOnly,
} from "../utils/date.js";

import env from "../config/env.js";
import { REPORT_PERIODS, composeReportEmail, sendReportEmail } from "../services/emailReportService.js";
import { cachedReport } from "../services/reportCache.js";

const MAX_RANGE_DAYS = 366 * 5;  // khoang ngay toi da cho 1 bao cao: 5 nam

/** Bo loc anh huong ket qua bao cao (phan cua khoa cache) */
const pickFilters = (query) => ({ walletId: query.walletId ?? null, categoryId: query.categoryId ?? null, type: query.type ?? null });

/**
 * Lay khoang ngay tu query (mac dinh thang nay). Bat buoc YYYY-MM-DD hop le,
 * from <= to va toi da 5 nam -> chan chuoi tuy y vao truy van / header file,
 * va chan khoang ngay khong lo lam treo vong lap theo ngay.
 */
export const resolveRange = (req) => {
  const from = req.query.fromDate;
  const to = req.query.toDate;
  if (!from && !to) {
    return { from: formatDate(startOfMonth()), to: formatDate(endOfMonth()) };
  }
  if (!isValidDateOnly(from) || !isValidDateOnly(to)) {
    throw badRequest("fromDate và toDate phải có dạng YYYY-MM-DD");
  }
  if (from > to) throw badRequest("fromDate phải trước hoặc bằng toDate");
  // So ngay giua 2 moc (86.400.000 ms = 1 ngay)
  const days = (parseDateOnly(to) - parseDateOnly(from)) / 86_400_000;
  if (days > MAX_RANGE_DAYS) throw badRequest("Khoảng thời gian tối đa là 5 năm");
  return { from, to };
};

/** GET /api/reports/overview: Tong quan dashboard */
export const overview = asyncHandler(async (req, res) => {
  // Lay tu cache neu du lieu chua doi; khong thi tinh lai va luu
  const data = await cachedReport(req.user.id, "overview", null, () => getOverview(req.user.id));
  return ok(res, data);
});

/** GET /api/reports/range: Bao cao theo khoang ngay */
export const rangeReport = asyncHandler(async (req, res) => {
  const { from, to } = resolveRange(req);
  const data = await cachedReport(req.user.id, "range", { from, to, ...pickFilters(req.query) }, () =>
    getReportByRange(req.user.id, from, to, req.query)
  );
  return ok(res, data);
});

/** GET /api/reports/daily-stats: Thu chi theo ngay */
export const dailyStats = asyncHandler(async (req, res) => {
  const { from, to } = resolveRange(req);
  const items = await cachedReport(req.user.id, "daily", { from, to, ...pickFilters(req.query) }, () =>
    getDailyStats(req.user.id, from, to, req.query)
  );
  return ok(res, { items, range: { from, to } });
});

/** GET /api/reports/weekly-stats: Thu chi theo tuan */
export const weeklyStats = asyncHandler(async (req, res) => {
  const { from, to } = resolveRange(req);
  const items = await cachedReport(req.user.id, "weekly", { from, to, ...pickFilters(req.query) }, () =>
    getWeeklyStats(req.user.id, from, to, req.query)
  );
  return ok(res, { items, range: { from, to } });
});

/** GET /api/reports/compare-months: So sanh thang nay voi thang truoc */
export const compareMonths = asyncHandler(async (req, res) => {
  const data = await cachedReport(req.user.id, "compare-months", null, () => getMonthlyComparison(req.user.id));
  return ok(res, data);
});

/** GET /api/reports/forecast: Du bao chi tieu cuoi thang */
export const forecast = asyncHandler(async (req, res) => {
  const data = await cachedReport(req.user.id, "forecast", null, () => getForecast(req.user.id));
  return ok(res, data);
});

// === Export Excel ===
/** GET /api/reports/export/excel: Xuat Excel */
export const exportExcel = asyncHandler(async (req, res) => {
  const { from, to } = resolveRange(req);
  const buffer = await exportTransactionsToExcel(req.user.id, from, to);
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="bao-cao-${from}_${to}.xlsx"`
  );
  res.send(Buffer.from(buffer));
});

// === Export CSV ===
/** GET /api/reports/export/csv: Xuat CSV */
export const exportCsv = asyncHandler(async (req, res) => {
  const { from, to } = resolveRange(req);
  const csv = await exportTransactionsToCsv(req.user.id, from, to);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="giao-dich-${from}_${to}.csv"`
  );
  // Them BOM UTF-8 o dau de Excel mo dung tieng Viet
  res.send(`\uFEFF${csv}`);
});

// === Export PDF ===
/** GET /api/reports/export/pdf: Xuat PDF */
export const exportPdf = asyncHandler(async (req, res) => {
  const { from, to } = resolveRange(req);
  const buffer = await exportReportToPDF(req.user.id, from, to);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="bao-cao-${from}_${to}.pdf"`
  );
  res.send(buffer);
});

// === Backup JSON ===
/** GET /api/reports/export/backup-json: Sao luu toan bo du lieu (JSON) */
export const exportBackupJson = asyncHandler(async (req, res) => {
  const backup = await exportUserBackupJson(req.user);
  const today = formatDate(new Date());
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="money-manager-backup-${today}.json"`
  );
  res.send(JSON.stringify(backup, null, 2));
});

// === Restore JSON backup ===
/** POST /api/reports/import/backup-json: Khoi phuc tu ban sao luu JSON */
export const restoreBackupJson = asyncHandler(async (req, res) => {
  if (!req.file?.buffer) throw badRequest("Vui lòng chọn file backup JSON");
  const text = req.file.buffer.toString("utf8");
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    throw badRequest("File JSON không hợp lệ");
  }
  // Dau van tay file sao luu: ghi nhat ky va nhan ra lan khoi phuc trung
  const fingerprint = crypto.createHash("sha256").update(text).digest("hex");
  const result = await restoreUserBackupJson(req.user.id, backup, { fingerprint, ipAddress: req.ip });
  return ok(res, result, "Khôi phục backup thành công");
});

// === Import transaction CSV ===
/** POST /api/reports/import/transactions-csv: Nhap giao dich tu CSV */
export const importTransactionsCsv = asyncHandler(async (req, res) => {
  if (!req.file?.buffer) {
    throw badRequest("Vui lòng chọn file CSV");
  }
  const result = await importTransactionsFromCsv(req.user.id, req.file.buffer.toString("utf8"));
  return ok(
    res,
    result,
    `Đã import ${result.imported} giao dịch` +
      (result.skipped ? `, bỏ qua ${result.skipped} dòng trùng` : "") +
      (result.failed ? `, ${result.failed} dòng lỗi` : "")
  );
});

// === Helper preset ranges (cho quick filter) ===
/** GET /api/reports/preset-ranges: Cac khoang ngay co san */
export const presetRanges = asyncHandler(async (req, res) => {
  const t = today();
  return ok(res, {
    today: { from: formatDate(t), to: formatDate(t) },
    yesterday: {
      from: formatDate(addDays(t, -1)),
      to: formatDate(addDays(t, -1)),
    },
    thisWeek: {
      from: formatDate(startOfWeek()),
      to: formatDate(addDays(startOfWeek(), 6)),
    },
    thisMonth: {
      from: formatDate(startOfMonth()),
      to: formatDate(endOfMonth()),
    },
    lastMonth: (() => {
      const lm = new Date(t.getFullYear(), t.getMonth() - 1, 1);
      return {
        from: formatDate(startOfMonth(lm)),
        to: formatDate(endOfMonth(lm)),
      };
    })(),
    thisYear: {
      from: formatDate(startOfYear()),
      to: `${t.getFullYear()}-12-31`,
    },
    last30Days: {
      from: formatDate(addDays(t, -29)),
      to: formatDate(t),
    },
  });
});


/**
 * GET /api/reports/cashflow-forecast: Du bao dong tien 30-90 ngay
 * Du bao dong tien 7-90 ngay (tien te chinh)
 */
export const cashflowForecast = asyncHandler(async (req, res) => {
  // So ngay du bao: 7-90, mac dinh 60
  const days = Math.min(90, Math.max(7, Number(req.query.days) || 60));
  return ok(res, await forecastCashflow(req.user.id, { days }));
});

// ===== Bao cao dinh ky qua email =====
/** Ky bao cao email hop le: weekly (mac dinh) hoac monthly */
const reportPeriodOf = (value) => {
  const period = value || "weekly";
  if (!REPORT_PERIODS.includes(period)) throw badRequest("Kỳ báo cáo phải là weekly hoặc monthly");
  return period;
};
/** Dia chi API cong khai de dung link "tat bao cao" trong email */
const publicBaseUrl = (req) => env.API_PUBLIC_URL || `${req.protocol}://${req.get("host")}`;

/**
 * GET /api/reports/email/preview: Xem truoc email bao cao tuan/thang
 * Xem truoc email bao cao ky vua roi (HTML hien trong iframe sandbox)
 */
export const emailReportPreview = asyncHandler(async (req, res) => {
  const period = reportPeriodOf(req.query.period);
  const email = await composeReportEmail(req.user.id, period, { baseUrl: publicBaseUrl(req) });
  return ok(res, {
    subject: email.subject,
    html: email.html,
    narrativeSource: email.narrative.source,
    hasActivity: email.data.hasActivity,
    range: { from: email.data.range.from, to: email.data.range.to, label: email.data.range.label },
  });
});

/**
 * POST /api/reports/email/send-test: Gui thu email bao cao
 * Gui ngay ban thu toi email cua nguoi dung (ke ca ky khong co giao dich)
 */
export const emailReportSendTest = asyncHandler(async (req, res) => {
  const period = reportPeriodOf(req.body?.period);
  const result = await sendReportEmail(req.user.id, period, { force: true, baseUrl: publicBaseUrl(req) });
  return ok(res, result, `Đã gửi báo cáo thử tới ${req.user.email}`);
});
