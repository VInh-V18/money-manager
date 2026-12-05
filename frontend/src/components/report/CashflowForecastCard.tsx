/**
 * The "Du bao dong tien" trong trang Bao cao: chon 30 / 60 / 90 ngay -> so du hien tai, diem thap nhat, so du cuoi ky,
 * canh bao ngay tong so du co the am / vi nao thieu tien cho khoan sap den, bieu do va danh sach khoan sap toi.
 * So lieu theo tien te chinh cua nguoi dung (backend da quy doi).
 */

import { useEffect, useState } from "react";
import { AlertTriangle, TrendingUp } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { reportService, type CashflowForecast } from "@/services/reportService";
import { cn, formatCurrency, formatDate, formatCompact } from "@/lib/utils";

/** Nhan loai khoan sap den */
const KIND_LABEL: Record<string, string> = {
  fixed: "Chi cố định",
  debt: "Trả nợ",
  recurring_income: "Thu định kỳ",
  recurring_expense: "Chi định kỳ",
};


/** Du bao so du 30/60/90 ngay: duong so du, diem thap nhat, khoan sap den, canh bao vi */
export function CashflowForecastCard() {
  const [days, setDays] = useState(60);
  const [data, setData] = useState<CashflowForecast | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Doi so ngay lien tuc: bo ket qua cua lan goi cu ve muon (tranh hien sai khoang)
    let alive = true;
    reportService
      .cashflowForecast(days)
      .then((f) => alive && (setData(f), setError(null)))
      .catch(() => alive && setError("Không tải được dự báo"));
    return () => {
      alive = false;
    };
  }, [days]);

  const currency = data?.baseCurrency;
  // Diem dau bieu do = so du hien tai, roi cac diem du bao
  const chart = data ? [{ date: data.horizon.from, balance: data.startBalance }, ...data.points] : [];
  const hasNegative = chart.some((p) => p.balance < 0);

  return (
    <Card className="mb-6">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <TrendingUp className="size-5" /> Dự báo dòng tiền
        </CardTitle>
        <div className="flex gap-1">
          {[30, 60, 90].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={cn("rounded-md px-2.5 py-1 text-xs font-medium", days === d ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/70")}
            >
              {d} ngày
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p className="text-sm text-destructive">{error}</p>}
        {data && (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">Hiện tại</div>
                <div className="text-lg font-semibold">{formatCurrency(data.startBalance, currency)}</div>
              </div>
              <div className={cn("rounded-lg border p-3", data.lowest.balance < 0 && "border-red-500/40")}>
                <div className="text-xs text-muted-foreground">Thấp nhất ({formatDate(data.lowest.date)})</div>
                <div className={cn("text-lg font-semibold", data.lowest.balance < 0 && "text-red-600")}>
                  {formatCurrency(data.lowest.balance, currency)}
                </div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">Sau {data.horizon.days} ngày</div>
                <div className="text-lg font-semibold">{formatCurrency(data.endBalance, currency)}</div>
              </div>
            </div>

            {(data.goesNegativeOn || data.walletWarnings.length > 0) && (
              <div className="space-y-1 rounded-lg bg-amber-500/10 p-3 text-sm">
                {data.goesNegativeOn && (
                  <p className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                    Tổng số dư có thể âm từ ngày <b>{formatDate(data.goesNegativeOn)}</b>.
                  </p>
                )}
                {data.walletWarnings.map((w) => (
                  <p key={w.walletId} className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                    Ví <b>{w.walletName}</b> thiếu {formatCurrency(w.shortfall, w.currency)} cho “{w.label}” ngày {formatDate(w.date)}.
                  </p>
                ))}
              </div>
            )}

            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chart} margin={{ left: 0, right: 8, top: 8 }}>
                  <defs>
                    <linearGradient id="forecastFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(8, 10) + "/" + d.slice(5, 7)} fontSize={11} minTickGap={20} />
                  <YAxis tickFormatter={formatCompact} fontSize={11} width={48} />
                  <Tooltip
                    formatter={(v: number) => [formatCurrency(v, currency), "Số dư dự kiến"]}
                    labelFormatter={(d: string) => formatDate(d)}
                  />
                  {/* Co luc am tien -> ve them duong 0 mau do */}
                  {hasNegative && <ReferenceLine y={0} stroke="#ef4444" strokeDasharray="4 4" />}
                  <Area type="monotone" dataKey="balance" stroke="#2563eb" fill="url(#forecastFill)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {data.scheduled.length > 0 && (
              <div>
                <div className="mb-1 text-sm font-medium">Khoản sắp tới</div>
                <ul className="divide-y text-sm">
                  {data.scheduled.slice(0, 8).map((e, i) => (
                    <li key={`${e.date}-${e.label}-${i}`} className="flex justify-between gap-2 py-1.5">
                      <span className="min-w-0 truncate">
                        <span className="text-muted-foreground">{formatDate(e.date)}</span> · {e.label}{" "}
                        <span className="text-xs text-muted-foreground">({KIND_LABEL[e.kind] || e.kind})</span>
                      </span>
                      <span className={cn("shrink-0 font-medium", e.amount >= 0 ? "text-emerald-600" : "text-red-600")}>
                        {e.amount >= 0 ? "+" : ""}
                        {formatCurrency(e.amount, currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Dựa trên khoản cố định, nợ đến hạn, thu/chi lặp lại phát hiện từ lịch sử và mức chi biến đổi trung bình{" "}
              {formatCurrency(data.assumptions.avgDailyVariableExpense, currency)}/ngày
              {data.assumptions.reliability === "low" && " — lịch sử còn ít nên dự báo chỉ mang tính tham khảo"}.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
