/**
 * The "Tinh trang he thong" trong trang Admin (an voi vai tro SUPPORT): DB, migration, Redis, job nen
 * va lich su chay tung job. Nut "Chay" (chay job ngay) chi hien voi SUPER_ADMIN (canRun).
 */

import { useCallback, useEffect, useState } from "react";
import { Play, RefreshCw, Server } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { adminService, type JobHealth, type SystemHealth } from "@/services/adminService";
import { cn, formatDateTime } from "@/lib/utils";
import { toastError } from "@/lib/notify";

/** Mau nhan theo trang thai he thong / lan chay job */
const STATUS_STYLE: Record<string, string> = {
  ok: "bg-emerald-500/15 text-emerald-600",
  success: "bg-emerald-500/15 text-emerald-600",
  degraded: "bg-amber-500/15 text-amber-600",
  partial: "bg-amber-500/15 text-amber-600",
  running: "bg-blue-500/15 text-blue-600",
  down: "bg-red-500/15 text-red-600",
  failed: "bg-red-500/15 text-red-600",
};

const STATUS_LABEL: Record<string, string> = {
  ok: "Ổn định",
  degraded: "Suy giảm",
  down: "Ngừng",
  success: "Thành công",
  partial: "Lỗi một phần",
  failed: "Thất bại",
  running: "Đang chạy",
};

/** Nhan trang thai (ban rieng cua file nay, khac Badge trong ui/avatar.tsx) */
const Badge = ({ status }: { status: string }) => (
  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_STYLE[status] || "bg-muted text-muted-foreground")}>
    {STATUS_LABEL[status] || status}
  </span>
);

/** Tinh trang he thong cho admin: DB, migration, Redis va lich su job nen */
export function SystemHealthCard({ canRun }: { canRun: boolean }) {
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [jobs, setJobs] = useState<JobHealth[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [h, j] = await Promise.all([adminService.systemHealth(), adminService.systemJobs()]);
      setHealth(h);
      setJobs(j.jobs);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Chay 1 job ngay. ran = false: job dang chay o may chu khac (khoa job) nen lan nay bo qua
  const runNow = async (name: string) => {
    setRunning(name);
    try {
      const result = await adminService.runJob(name);
      toast.success(result.ran ? `Job ${name}: ${STATUS_LABEL[result.status] || result.status}` : "Job đang chạy ở instance khác");
      await load();
    } catch (err) {
      toastError(err);
    } finally {
      setRunning(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <Server className="size-5" /> Tình trạng hệ thống
          {health && <Badge status={health.status} />}
        </CardTitle>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={cn("size-4", loading && "animate-spin")} /> Làm mới
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {health && (
          <div className="grid gap-2 sm:grid-cols-4">
            {(["database", "migrations", "redis", "jobs"] as const).map((key) => {
              const check = health.checks[key];
              const label = { database: "Cơ sở dữ liệu", migrations: "Migration", redis: "Redis", jobs: "Job nền" }[key];
              return (
                <div key={key} className="rounded-lg border p-3 text-sm">
                  <div className="text-muted-foreground">{label}</div>
                  <div className="mt-1 font-medium">
                    {check.skipped ? "Không dùng" : check.ok ? "Hoạt động" : "Lỗi"}
                    {check.latencyMs !== undefined && !check.skipped && (
                      <span className="ml-1 text-xs text-muted-foreground">{check.latencyMs}ms</span>
                    )}
                  </div>
                  {!check.ok && check.error && <div className="mt-1 text-xs text-red-600">{check.error}</div>}
                </div>
              );
            })}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Job</th>
                <th className="py-2 pr-3 font-medium">Lịch (giờ VN)</th>
                <th className="py-2 pr-3 font-medium">Lần chạy gần nhất</th>
                <th className="py-2 pr-3 font-medium">Lỗi 24h</th>
                {canRun && <th className="py-2" />}
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.name} className="border-t align-top">
                  <td className="py-2 pr-3">
                    <div className="font-medium">{job.description}</div>
                    <div className="text-xs text-muted-foreground">{job.name}</div>
                  </td>
                  <td className="py-2 pr-3 font-mono text-xs">{job.schedule}</td>
                  <td className="py-2 pr-3">
                    {job.lastRun ? (
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Badge status={job.lastRun.status} />
                          {/* Qua lau khong co lan chay thanh cong (vd may chu ngu) -> canh bao */}
                          {job.stale && <Badge status="degraded" />}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {formatDateTime(job.lastRun.startedAt)}
                          {job.lastRun.durationMs !== null && ` · ${job.lastRun.durationMs}ms`}
                        </div>
                        {job.lastRun.error && <div className="text-xs text-red-600">{job.lastRun.error}</div>}
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">Chưa chạy</span>
                    )}
                  </td>
                  <td className={cn("py-2 pr-3", job.failures24h > 0 && "font-semibold text-red-600")}>{job.failures24h}</td>
                  {canRun && (
                    <td className="py-2 text-right">
                      <Button size="sm" variant="ghost" disabled={running !== null} onClick={() => runNow(job.name)}>
                        <Play className={cn("size-4", running === job.name && "animate-pulse")} /> Chạy
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
