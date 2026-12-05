import api from "@/lib/axios";
import type { ForecastData, MonthlyComparison, OverviewData, RangeReport, DailyStat, WeeklyStat } from "@/types";

const asDailyStats = (value: unknown): DailyStat[] =>
  Array.isArray(value) ? (value as DailyStat[]) : [];

const asWeeklyStats = (value: unknown): WeeklyStat[] =>
  Array.isArray(value) ? (value as WeeklyStat[]) : [];

export type ReportFilters = {
  type?: "income" | "expense";
  walletId?: number;
  categoryId?: number;
};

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

export interface ReportEmailPreview {
  subject: string;
  html: string;
  narrativeSource: "ai" | "rules";
  hasActivity: boolean;
  range: { from: string; to: string; label: string };
}

export type ReportEmailPeriod = "weekly" | "monthly";

export const reportService = {
  /** Email bao cao ky vua roi (HTML) */
  emailPreview: (period: ReportEmailPeriod) =>
    api.get("/reports/email/preview", { params: { period }, timeout: 60_000 }).then((r) => r.data.data as ReportEmailPreview),
  emailSendTest: (period: ReportEmailPeriod) =>
    api
      .post("/reports/email/send-test", { period }, { timeout: 60_000 })
      .then((r) => ({ message: r.data.message as string, ...(r.data.data as { sent: boolean }) })),

  cashflowForecast: (days = 60) =>
    api.get("/reports/cashflow-forecast", { params: { days } }).then((r) => r.data.data as CashflowForecast),

  overview: () =>
    api.get("/reports/overview").then((r) => r.data.data as OverviewData),

  range: (fromDate?: string, toDate?: string, filters: ReportFilters = {}) =>
    api
      .get("/reports/range", { params: { fromDate, toDate, ...filters } })
      .then((r) => r.data.data as RangeReport),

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

  compareMonths: () =>
    api.get("/reports/compare-months").then((r) => r.data.data as MonthlyComparison),

  forecast: () => api.get("/reports/forecast").then((r) => r.data.data as ForecastData),

  presetRanges: () => api.get("/reports/preset-ranges").then((r) => r.data.data),

  exportExcel: (fromDate?: string, toDate?: string) =>
    api.get("/reports/export/excel", {
      params: { fromDate, toDate },
      responseType: "blob",
    }),

  exportCsv: (fromDate?: string, toDate?: string) =>
    api.get("/reports/export/csv", {
      params: { fromDate, toDate },
      responseType: "blob",
    }),

  exportPdf: (fromDate?: string, toDate?: string) =>
    api.get("/reports/export/pdf", {
      params: { fromDate, toDate },
      responseType: "blob",
    }),

  exportBackupJson: () =>
    api.get("/reports/export/backup-json", {
      responseType: "blob",
    }),

  restoreBackupJson: (file: File) => {
    const fd = new FormData();
    fd.append("backup", file);
    return api
      .post("/reports/import/backup-json", fd, { headers: { "Content-Type": "multipart/form-data" } })
      .then((r) => r.data.data as Record<string, number>);
  },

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
