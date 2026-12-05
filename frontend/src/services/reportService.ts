/**
 * Goi API /api/reports: bao cao, xuat file (Excel / CSV / PDF / JSON), sao luu - khoi phuc, bao cao email.
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";
import type { ForecastData, MonthlyComparison, OverviewData, RangeReport, DailyStat, WeeklyStat } from "@/types";

/** Du lieu khong phai mang -> mang rong (bieu do khong vo) */
const asDailyStats = (value: unknown): DailyStat[] =>
  Array.isArray(value) ? (value as DailyStat[]) : [];

/** Nhu tren, cho thong ke theo tuan */
const asWeeklyStats = (value: unknown): WeeklyStat[] =>
  Array.isArray(value) ? (value as WeeklyStat[]) : [];

/** Bo loc chung cho cac bao cao */
export type ReportFilters = {
  type?: "income" | "expense";
  walletId?: number;
  categoryId?: number;
};

/** Du bao so du nhung ngay toi: diem thap nhat, ngay co the am tien, cac khoan dinh ky sap toi, vi nao se thieu */
export interface CashflowForecast {
  baseCurrency: string;
  horizon: { from: string; to: string; days: number };
  startBalance: number;
  endBalance: number;
  lowest: { date: string; balance: number };
  goesNegativeOn: string | null;
  points: Array<{ date: string; balance: number; events: Array<{ label: string; amount: number; kind: string }> }>;
  scheduled: Array<{ date: string; label: string; amount: number; kind: string }>;
  walletWarnings: Array<{ walletId: number; walletName: string; date: string; label: string; shortfall: number; currency: string }>;
  assumptions: { historyDaysUsed: number; avgDailyVariableIncome: number; avgDailyVariableExpense: number; reliability: "good" | "fair" | "low" };
}

/** Ban xem truoc email bao cao; narrativeSource: loi nhan xet do AI viet hay theo quy tac co dinh */
export interface ReportEmailPreview {
  subject: string;
  html: string;
  narrativeSource: "ai" | "rules";
  hasActivity: boolean;
  range: { from: string; to: string; label: string };
}

/** Ky bao cao email */
export type ReportEmailPeriod = "weekly" | "monthly";

export const reportService = {
  /** Email bao cao ky vua roi (HTML) */
  emailPreview: (period: ReportEmailPeriod) =>
    api.get("/reports/email/preview", { params: { period }, timeout: 60_000 }).then((r) => r.data.data as ReportEmailPreview),
  // POST /api/reports/email/send-test: Gui thu email bao cao
  emailSendTest: (period: ReportEmailPeriod) =>
    api
      .post("/reports/email/send-test", { period }, { timeout: 60_000 })
      .then((r) => ({ message: r.data.message as string, ...(r.data.data as { sent: boolean }) })),

  // GET /api/reports/cashflow-forecast: Du bao dong tien 30-90 ngay
  cashflowForecast: (days = 60) =>
    api.get("/reports/cashflow-forecast", { params: { days } }).then((r) => r.data.data as CashflowForecast),

  // GET /api/reports/overview: Tong quan dashboard
  overview: () =>
    api.get("/reports/overview").then((r) => r.data.data as OverviewData),

  // GET /api/reports/range: Bao cao theo khoang ngay
  range: (fromDate?: string, toDate?: string, filters: ReportFilters = {}) =>
    api
      .get("/reports/range", { params: { fromDate, toDate, ...filters } })
      .then((r) => r.data.data as RangeReport),

  // GET /api/reports/daily-stats: Thu chi theo ngay
  dailyStats: (fromDate: string, toDate: string, filters: ReportFilters = {}) =>
    api
      .get("/reports/daily-stats", { params: { fromDate, toDate, ...filters } })
      .then((r) => {
        const data = r.data?.data;
        return {
          items: asDailyStats(data?.items),
          range: data?.range || { from: fromDate, to: toDate },
        };
      }),

  // GET /api/reports/weekly-stats: Thu chi theo tuan
  weeklyStats: (fromDate: string, toDate: string, filters: ReportFilters = {}) =>
    api
      .get("/reports/weekly-stats", { params: { fromDate, toDate, ...filters } })
      .then((r) => {
        const data = r.data?.data;
        return {
          items: asWeeklyStats(data?.items),
          range: data?.range || { from: fromDate, to: toDate },
        };
      }),

  // GET /api/reports/compare-months: So sanh thang nay voi thang truoc
  compareMonths: () =>
    api.get("/reports/compare-months").then((r) => r.data.data as MonthlyComparison),

  // GET /api/reports/forecast: Du bao chi tieu cuoi thang
  forecast: () => api.get("/reports/forecast").then((r) => r.data.data as ForecastData),

  // GET /api/reports/preset-ranges: Cac khoang ngay co san
  presetRanges: () => api.get("/reports/preset-ranges").then((r) => r.data.data),

  // GET /api/reports/export/excel: Xuat Excel
  exportExcel: (fromDate?: string, toDate?: string) =>
    api.get("/reports/export/excel", {
      params: { fromDate, toDate },
      responseType: "blob",
    }),

  // GET /api/reports/export/csv: Xuat CSV
  exportCsv: (fromDate?: string, toDate?: string) =>
    api.get("/reports/export/csv", {
      params: { fromDate, toDate },
      responseType: "blob",
    }),

  // GET /api/reports/export/pdf: Xuat PDF
  exportPdf: (fromDate?: string, toDate?: string) =>
    api.get("/reports/export/pdf", {
      params: { fromDate, toDate },
      responseType: "blob",
    }),

  // GET /api/reports/export/backup-json: Sao luu toan bo du lieu (JSON)
  exportBackupJson: () =>
    api.get("/reports/export/backup-json", {
      responseType: "blob",
    }),

  // POST /api/reports/import/backup-json: Khoi phuc tu ban sao luu JSON
  restoreBackupJson: (file: File) => {
    const fd = new FormData();
    fd.append("backup", file);
    return api
      .post("/reports/import/backup-json", fd, { headers: { "Content-Type": "multipart/form-data" } })
      .then((r) => r.data.data as Record<string, number>);
  },

  // POST /api/reports/import/transactions-csv: Nhap giao dich tu CSV
  importTransactionsCsv: (file: File) => {
    const fd = new FormData();
    fd.append("csv", file);
    return api
      .post("/reports/import/transactions-csv", fd, { headers: { "Content-Type": "multipart/form-data" } })
      .then((r) => r.data.data as { imported: number; skipped?: number; failed: number; errors: Array<{ line: number; reason: string }> });
  },
};

/** Helper download blob xuống file */
export const downloadBlob = (blob: Blob, filename: string) => {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
};
