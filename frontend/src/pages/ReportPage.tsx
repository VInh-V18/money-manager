/**
 * Trang Bao cao (/reports): du bao dong tien (CashflowForecastCard), chon khoang ngay (co san: hom nay, 7 / 30 ngay,
 * thang nay), xuat / nhap du lieu (ReportDataActions), tong thu / chi / chenh lech, diem suc khoe tai chinh + goi y,
 * so sanh thang nay voi thang truoc, du bao chi tieu cuoi thang, bieu do theo ngay / tuan, co cau thu chi theo
 * danh muc, cac giao dich lon nhat. Tu tai lai ngam khi giao dich thay doi.
 */

import { useEffect, useState, useCallback } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { PageHeader } from "@/components/common/PageHeader";
import { CashflowForecastCard } from "@/components/report/CashflowForecastCard";
import { EmptyState } from "@/components/common/EmptyState";
import { reportService } from "@/services/reportService";
import { onTransactionsChanged } from "@/lib/realtime";
import { formatCurrency, toISODate, formatCompact } from "@/lib/utils";
import type { ForecastData, MonthlyComparison, RangeReport, DailyStat, WeeklyStat } from "@/types";
import { toastError } from "@/lib/notify";
import { CategoryPieCard } from "@/components/report/CategoryPieCard";
import { ReportDataActions, type ImportErrorItem } from "@/components/report/ReportDataActions";

/** Khoang ngay co san: days = so ngay lui lai tinh tu hom nay; monthly = tron thang hien tai */
const PRESETS = [
  { label: "Hôm nay", days: 0 },
  { label: "7 ngày qua", days: 6 },
  { label: "30 ngày qua", days: 29 },
  { label: "Tháng này", monthly: true },
];

/** Nhan va mau theo muc suc khoe tai chinh backend cham */
const healthMeta = {
  good: { label: "Tốt", color: "bg-success", text: "text-success" },
  fair: { label: "Ổn", color: "bg-primary", text: "text-primary" },
  watch: { label: "Cần chú ý", color: "bg-warning", text: "text-warning" },
  risk: { label: "Rủi ro", color: "bg-destructive", text: "text-destructive" },
} as const;


export default function ReportPage() {
  // Mac dinh: 30 ngay gan nhat (tinh ca hom nay)
  const [range, setRange] = useState({
    from: toISODate(new Date(new Date().setDate(new Date().getDate() - 29))),
    to: toISODate(new Date()),
  });
  const [report, setReport] = useState<RangeReport | null>(null);
  const [dailyStats, setDailyStats] = useState<DailyStat[]>([]);
  const [weeklyStats, setWeeklyStats] = useState<WeeklyStat[]>([]);
  const [comparison, setComparison] = useState<MonthlyComparison | null>(null);
  const [forecast, setForecast] = useState<ForecastData | null>(null);
  // Cac dong loi cua lan nhap CSV gan nhat (hien toi da 20 dong)
  const [importErrors, setImportErrors] = useState<ImportErrorItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Tai moi so lieu cua trang cung luc; so sanh thang va du bao khong phu thuoc khoang ngay
  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!silent) setLoading(true);
    try {
      const [r, d, w, c, f] = await Promise.all([
        reportService.range(range.from, range.to),
        reportService.dailyStats(range.from, range.to),
        reportService.weeklyStats(range.from, range.to),
        reportService.compareMonths(),
        reportService.forecast(),
      ]);
      setReport(r);
      setDailyStats(d.items);
      setWeeklyStats(w.items);
      setComparison(c);
      setForecast(f);
    } catch (err) {
      toastError(err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [range]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => onTransactionsChanged(() => {
    void load({ silent: true });
  }), [load]);

  // Chon khoang ngay co san -> doi range -> load chay lai
  const setPreset = (p: typeof PRESETS[number]) => {
    const today = new Date();
    if (p.monthly) {
      const first = new Date(today.getFullYear(), today.getMonth(), 1);
      const last = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      setRange({ from: toISODate(first), to: toISODate(last) });
    } else if (typeof p.days === "number") {
      const start = new Date();
      start.setDate(start.getDate() - p.days);
      setRange({ from: toISODate(start), to: toISODate(today) });
    }
  };

  // top 8 expense categories cho pie
  const expensePie = (report?.byCategory || [])
    .filter((c) => c.type === "expense")
    .slice(0, 8);

  // Top 6 danh muc thu cho bieu do tron
  const incomePie = (report?.byCategory || [])
    .filter((c) => c.type === "income")
    .slice(0, 6);

  return (
    <div>
      <PageHeader
        title="Báo cáo"
        description="Phân tích thu chi và xuất Excel/PDF"
      />

      <CashflowForecastCard />

      {/* Range picker + presets */}
      <Card className="mb-6">
        <CardContent className="p-5">
          <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto] items-end">
            <div className="space-y-2">
              <Label htmlFor="report-from">Từ ngày</Label>
              <Input id="report-from" type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="report-to">Đến ngày</Label>
              <Input id="report-to" type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
            </div>
            <ReportDataActions range={range} onDataChanged={() => void load({ silent: true })} onImportErrors={setImportErrors} />
          </div>

          <div className="flex flex-wrap gap-2 mt-4">
            {PRESETS.map((p) => (
              <Button key={p.label} size="sm" variant="ghost" onClick={() => setPreset(p)}>
                {p.label}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      {importErrors.length > 0 && (
        <Card className="mb-6 border-warning/40">
          <CardHeader>
            <CardTitle>Lỗi import CSV</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {importErrors.slice(0, 20).map((item) => (
              <div key={`${item.line}-${item.reason}`} className="rounded-lg border px-3 py-2 text-sm">
                <span className="font-medium">Dòng {item.line}:</span>{" "}
                <span className="text-muted-foreground">{item.reason}</span>
              </div>
            ))}
            {importErrors.length > 20 && (
              <p className="text-xs text-muted-foreground">Còn {importErrors.length - 20} lỗi khác trong file.</p>
            )}
          </CardContent>
        </Card>
      )}

      {loading || !report ? (
        <Card><CardContent className="p-8">Đang tải báo cáo...</CardContent></Card>
      ) : (
        <div className="space-y-6">
          {/* Summary */}
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardContent className="p-5">
                <p className="text-sm text-muted-foreground">Thu nhập</p>
                <p className="text-2xl font-bold mt-1 text-income">{formatCurrency(report.summary.income)}</p>
                <p className="text-xs text-muted-foreground mt-1">{report.summary.incomeCount} giao dịch</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-sm text-muted-foreground">Chi tiêu</p>
                <p className="text-2xl font-bold mt-1 text-expense">{formatCurrency(report.summary.expense)}</p>
                <p className="text-xs text-muted-foreground mt-1">{report.summary.expenseCount} giao dịch</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-sm text-muted-foreground">Còn lại</p>
                <p className={`text-2xl font-bold mt-1 ${report.summary.net >= 0 ? "text-income" : "text-expense"}`}>
                  {formatCurrency(report.summary.net)}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Tỉ lệ tiết kiệm: {report.summary.savingRate}%
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Sức khỏe tài chính</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className={`text-4xl font-bold ${healthMeta[report.financialHealth.level].text}`}>
                    {report.financialHealth.score}/100
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Trạng thái: {healthMeta[report.financialHealth.level].label}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  <div>
                    <p className="text-muted-foreground">Vượt ngân sách</p>
                    <p className="font-semibold">{report.financialHealth.exceededBudgets}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Nợ quá hạn</p>
                    <p className="font-semibold">{report.financialHealth.overdueDebts}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Ví thấp</p>
                    <p className="font-semibold">{report.financialHealth.lowWallets}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Ví âm</p>
                    <p className="font-semibold">{report.financialHealth.negativeWallets}</p>
                  </div>
                </div>
              </div>
              <Progress value={report.financialHealth.score} indicatorClassName={healthMeta[report.financialHealth.level].color} />
              {report.financialHealth.suggestions.length > 0 ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {report.financialHealth.suggestions.map((item) => (
                    <div key={item} className="rounded-lg border px-3 py-2 text-sm text-muted-foreground">
                      {item}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Không có cảnh báo lớn trong kỳ báo cáo này.</p>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {comparison && (
              <Card>
                <CardHeader>
                  <CardTitle>So sánh tháng này</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-lg border p-3">
                      <p className="text-sm text-muted-foreground">Thu nhập tháng này</p>
                      <p className="mt-1 text-xl font-semibold text-income">{formatCurrency(comparison.current.income)}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {comparison.change.income >= 0 ? "+" : ""}{comparison.change.income}% so với tháng trước
                      </p>
                    </div>
                    <div className="rounded-lg border p-3">
                      <p className="text-sm text-muted-foreground">Chi tiêu tháng này</p>
                      <p className="mt-1 text-xl font-semibold text-expense">{formatCurrency(comparison.current.expense)}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {comparison.change.expense >= 0 ? "+" : ""}{comparison.change.expense}% so với tháng trước
                      </p>
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-lg bg-muted p-3 text-sm">
                      <p className="text-muted-foreground">Tháng trước thu</p>
                      <p className="font-semibold">{formatCurrency(comparison.previous.income)}</p>
                    </div>
                    <div className="rounded-lg bg-muted p-3 text-sm">
                      <p className="text-muted-foreground">Tháng trước chi</p>
                      <p className="font-semibold">{formatCurrency(comparison.previous.expense)}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {forecast && (
              <Card>
                <CardHeader>
                  <CardTitle>Dự báo cuối tháng</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-lg border p-3">
                      <p className="text-sm text-muted-foreground">Chi trung bình/ngày</p>
                      <p className="mt-1 text-xl font-semibold">{formatCurrency(forecast.avgDailyExpense)}</p>
                    </div>
                    <div className="rounded-lg border p-3">
                      <p className="text-sm text-muted-foreground">Dự báo chi cả tháng</p>
                      <p className="mt-1 text-xl font-semibold text-expense">{formatCurrency(forecast.projectedMonthExpense)}</p>
                    </div>
                  </div>
                  <div className="rounded-lg bg-muted p-3 text-sm">
                    <p className="text-muted-foreground">Dự kiến còn lại cuối tháng</p>
                    <p className={`text-lg font-semibold ${forecast.projectedRemainingByMonthEnd >= 0 ? "text-income" : "text-expense"}`}>
                      {formatCurrency(forecast.projectedRemainingByMonthEnd)}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Đã qua {forecast.daysPassed} ngày, còn {forecast.daysLeft} ngày trong tháng.
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>

          {/* Daily bar chart */}
          <Card>
            <CardHeader>
              <CardTitle>Biến động theo ngày</CardTitle>
            </CardHeader>
            <CardContent>
              {dailyStats.length === 0 ? (
                <EmptyState title="Chưa có dữ liệu" />
              ) : (
                <div className="mx-auto h-[300px] w-full min-w-0 overflow-hidden">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dailyStats} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis dataKey="date" tickFormatter={(d) => d.slice(5)} fontSize={11} />
                    <YAxis
                      tickFormatter={formatCompact}
                      fontSize={11}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: 8,
                        backgroundColor: "hsl(var(--popover))",
                        border: "1px solid hsl(var(--border))",
                      }}
                      formatter={(v: number) => formatCurrency(v)}
                    />
                    <Legend />
                    <Bar dataKey="income" name="Thu" fill="hsl(var(--success))" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expense" name="Chi" fill="hsl(var(--destructive))" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Dòng tiền theo tuần</CardTitle>
            </CardHeader>
            <CardContent>
              {weeklyStats.length === 0 ? (
                <EmptyState title="Chưa có dữ liệu tuần" />
              ) : (
                <div className="mx-auto h-[280px] w-full min-w-0 overflow-hidden">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={weeklyStats} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis dataKey="weekStart" tickFormatter={(d) => d.slice(5)} fontSize={11} />
                    <YAxis
                      tickFormatter={formatCompact}
                      fontSize={11}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: 8,
                        backgroundColor: "hsl(var(--popover))",
                        border: "1px solid hsl(var(--border))",
                      }}
                      labelFormatter={(_, payload) => {
                        const item = payload?.[0]?.payload as WeeklyStat | undefined;
                        return item ? `${item.weekStart} - ${item.weekEnd}` : "";
                      }}
                      formatter={(v: number) => formatCurrency(v)}
                    />
                    <Legend />
                    <Bar dataKey="income" name="Thu" fill="hsl(var(--success))" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expense" name="Chi" fill="hsl(var(--destructive))" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="net" name="Còn lại" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Pie charts */}
          <div className="grid gap-4 md:grid-cols-2">
            <CategoryPieCard title="Cơ cấu chi tiêu" emptyTitle="Chưa có chi tiêu" data={expensePie} fallbackColor="#6B7280" />
            <CategoryPieCard title="Cơ cấu thu nhập" emptyTitle="Chưa có thu nhập" data={incomePie} fallbackColor="#10B981" />
          </div>

          {/* Top transactions */}
          {report.topTransactions && report.topTransactions.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Giao dịch lớn nhất</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <ul className="divide-y">
                  {report.topTransactions.map((tx) => (
                    <li key={tx.id} className="flex items-center justify-between p-4">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{tx.description || tx.Category?.name || "(không mô tả)"}</p>
                        <p className="text-xs text-muted-foreground">{tx.transactionDate}</p>
                      </div>
                      <p className={`font-semibold ${tx.type === "income" ? "text-income" : "text-expense"}`}>
                        {formatCurrency(tx.amount)}
                      </p>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
