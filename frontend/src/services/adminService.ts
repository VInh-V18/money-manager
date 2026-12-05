/**
 * Goi API /api/admin (khu quan tri): thong ke, nguoi dung, gop y, nhat ky, suc khoe he thong, job nen.
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";
import type { ActivityLog, Feedback, PaginatedResult, User } from "@/types";

/** So lieu tong quan trang quan tri */
export interface AdminDashboard {
  totalUsers: number;
  newUsersToday: number;
  totalTransactions: number;
  totalWallets: number;
  openFeedback: number;
  failedLoginsToday: number;
}

/** So nguoi dang ky moi theo ngay (count co the ve dang chuoi tu SQL COUNT) */
export interface AdminUserGrowth {
  date: string;
  count: number | string;
}

/** Ket qua kiem tra 1 thanh phan (DB, migration, Redis, job): skipped = khong cau hinh nen bo qua */
export interface HealthCheck {
  ok: boolean;
  skipped?: boolean;
  latencyMs?: number;
  error?: string;
}

/** Suc khoe he thong: down = thanh phan bat buoc hong, degraded = thanh phan phu hong */
export interface SystemHealth {
  status: "ok" | "degraded" | "down";
  version: string;
  uptimeSec: number;
  checks: Record<"database" | "migrations" | "redis" | "jobs", HealthCheck>;
}

/** 1 job chay ngam (cron) kem lan chay gan nhat */
export interface JobHealth {
  name: string;
  description: string;
  schedule: string;
  lastRun: {
    id: number;
    status: "running" | "success" | "partial" | "failed";
    startedAt: string;
    durationMs: number | null;
    summary: Record<string, unknown> | null;
    error: string | null;
  } | null;
  lastSuccessAt: string | null;
  failures24h: number;
  stale: boolean;
  healthy: boolean;
}

export const adminService = {
  // GET /api/admin/system/health: Suc khoe he thong (DB, Redis, job)
  systemHealth: () => api.get("/admin/system/health").then((r) => r.data.data as SystemHealth),

  // GET /api/admin/system/jobs: Lich su job nen + hang doi
  systemJobs: () =>
    api.get("/admin/system/jobs").then((r) => r.data.data as { jobs: JobHealth[] }),

  // POST /api/admin/system/jobs/{name}/run: Chay ngay mot job nen
  runJob: (name: string) =>
    api
      .post(`/admin/system/jobs/${name}/run`)
      .then((r) => r.data.data as { ran: boolean; status: string; runId?: number }),

  // GET /api/admin/dashboard: So lieu quan tri
  dashboard: () => api.get("/admin/dashboard").then((r) => r.data.data as AdminDashboard),

  // GET /api/admin/user-growth: Tang truong nguoi dung
  userGrowth: () =>
    api.get("/admin/user-growth").then((r) => r.data.data.items as AdminUserGrowth[]),

  // GET /api/admin/users: Danh sach nguoi dung
  users: (page = 1, limit = 20, q = "", role = "") =>
    api
      .get("/admin/users", { params: { page, limit, q: q || undefined, role: role || undefined } })
      .then((r) => r.data.data as PaginatedResult<User>),

  // PUT /api/admin/users/{id}/role: Doi vai tro nguoi dung
  updateUserRole: (id: number, role: User["role"]) =>
    api
      .put(`/admin/users/${id}/role`, { role })
      .then((r) => r.data.data.user as User),

  // GET /api/admin/feedback: Gop y cua nguoi dung
  feedback: (page = 1, limit = 20) =>
    api
      .get("/admin/feedback", { params: { page, limit } })
      .then((r) => r.data.data as PaginatedResult<Feedback>),

  // PUT /api/admin/feedback/{id}/status: Cap nhat trang thai gop y
  updateFeedbackStatus: (id: number, status: Feedback["status"]) =>
    api
      .put(`/admin/feedback/${id}/status`, { status })
      .then((r) => r.data.data.feedback as Feedback),

  // GET /api/admin/system-logs: Nhat ky he thong
  systemLogs: (page = 1, limit = 20) =>
    api
      .get("/admin/system-logs", { params: { page, limit } })
      .then((r) => r.data.data as PaginatedResult<ActivityLog>),
};
