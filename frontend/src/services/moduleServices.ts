/**
 * Goi API cac module nho: ngan sach, chi phi co dinh, muc tieu, khoan no, mau chi nhanh, thong bao.
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";
import type { ApiBody } from "@/types/api";
import type {
  Budget,
  BudgetSummary,
  FixedExpense,
  Goal,
  Debt,
  ExpenseTemplate,
  Notification,
  NotificationPreference,
  PaginatedResult,
  Transaction,
} from "@/types";

/** Du lieu khong phai mang (API loi / rong) -> mang rong, tranh vo trang */
const asArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

// ===== Budget =====
export const budgetService = {
  // GET /api/budgets: Danh sach ngan sach
  list: () =>
    api
      .get("/budgets")
      .then((r) => asArray<Budget>(r.data?.data?.items ?? r.data?.data?.budgets)),
  // GET /api/budgets/summary: Tinh hinh dung ngan sach ky hien tai
  summary: () => api.get("/budgets/summary").then((r) => r.data.data as BudgetSummary),
  // GET /api/budgets/suggestions: Goi y ngan sach tu lich su chi
  suggestions: () =>
    api.get("/budgets/suggestions").then((r) => r.data.data as {
      items: Array<{
        categoryId: number;
        category: { id: number; name: string; icon: string; color: string; type: string } | null;
        spent: number;
        count: number;
        suggestedAmount: number;
        reason: string;
      }>;
      range: { from: string; to: string };
    }),
  // GET /api/budgets/{id}: Chi tiet ngan sach
  get: (id: number) => api.get(`/budgets/${id}`).then((r) => r.data.data.budget as Budget),
  // POST /api/budgets: Tao ngan sach
  create: (data: ApiBody<"/budgets", "post">) =>
    api.post("/budgets", data).then((r) => r.data.data.budget as Budget),
  // PUT /api/budgets/{id}: Sua ngan sach
  update: (id: number, data: ApiBody<"/budgets/{id}", "put">) =>
    api.put(`/budgets/${id}`, data).then((r) => r.data.data.budget as Budget),
  // DELETE /api/budgets/{id}: Xoa ngan sach
  remove: (id: number) => api.delete(`/budgets/${id}`).then((r) => r.data),
};

// ===== FixedExpense =====
export interface RecurringSuggestion {
  key: string;
  type: "expense" | "income";
  name: string;
  amount: number;
  currency?: string;
  frequency: string;
  frequencyLabel: string;
  occurrences: number;
  lastDate: string;
  nextExpectedDate: string;
  monthlyEstimate: number;
  walletId: number | null;
  walletName?: string | null;
  categoryId: number | null;
  categoryName: string | null;
  confidence: number;
}

export const fixedExpenseService = {
  // GET /api/fixed-expenses/suggestions: Khoan lap lai phat hien tu lich su
  suggestions: (type: "expense" | "income" = "expense") =>
    api
      .get("/fixed-expenses/suggestions", { params: { type } })
      .then((r) => asArray<RecurringSuggestion>(r.data?.data?.items)),
  // POST /api/fixed-expenses/suggestions/accept: Theo doi khoan lap lai duoc goi y
  acceptSuggestion: (key: string, overrides: Omit<ApiBody<"/fixed-expenses/suggestions/accept", "post">, "key"> = {}) =>
    api.post("/fixed-expenses/suggestions/accept", { key, ...overrides }).then((r) => r.data.data.fixedExpense as FixedExpense),
  // POST /api/fixed-expenses/suggestions/dismiss: Bo qua goi y khoan lap lai
  dismissSuggestion: (key: string) => api.post("/fixed-expenses/suggestions/dismiss", { key }).then((r) => r.data),
  // GET /api/fixed-expenses: Danh sach khoan chi co dinh
  list: () =>
    api.get("/fixed-expenses").then((r) => asArray<FixedExpense>(r.data?.data?.items)),
  // GET /api/fixed-expenses/{id}: Chi tiet khoan chi co dinh
  get: (id: number) =>
    api.get(`/fixed-expenses/${id}`).then((r) => r.data.data.fixedExpense as FixedExpense),
  // POST /api/fixed-expenses: Tao khoan chi co dinh
  create: (data: ApiBody<"/fixed-expenses", "post">) =>
    api.post("/fixed-expenses", data).then((r) => r.data.data.fixedExpense as FixedExpense),
  // PUT /api/fixed-expenses/{id}: Sua khoan chi co dinh
  update: (id: number, data: ApiBody<"/fixed-expenses/{id}", "put">) =>
    api.put(`/fixed-expenses/${id}`, data).then((r) => r.data.data.fixedExpense as FixedExpense),
  // DELETE /api/fixed-expenses/{id}: Xoa khoan chi co dinh
  remove: (id: number) => api.delete(`/fixed-expenses/${id}`).then((r) => r.data),
  // POST /api/fixed-expenses/generate-due: Sinh ngay cac khoan den han
  generateDue: () =>
    api.post("/fixed-expenses/generate-due").then((r) => r.data.data),
};

// ===== Goal =====
export const goalService = {
  // GET /api/goals: Danh sach muc tieu
  list: () => api.get("/goals").then((r) => asArray<Goal>(r.data?.data?.items)),
  // GET /api/goals/{id}: Chi tiet muc tieu
  get: (id: number) => api.get(`/goals/${id}`).then((r) => r.data.data.goal as Goal),
  // POST /api/goals: Tao muc tieu
  create: (data: ApiBody<"/goals", "post">) =>
    api.post("/goals", data).then((r) => r.data.data.goal as Goal),
  // PUT /api/goals/{id}: Sua muc tieu
  update: (id: number, data: ApiBody<"/goals/{id}", "put">) =>
    api.put(`/goals/${id}`, data).then((r) => r.data.data.goal as Goal),
  // DELETE /api/goals/{id}: Xoa muc tieu
  remove: (id: number) => api.delete(`/goals/${id}`).then((r) => r.data),
  // POST /api/goals/{id}/add: Nap tien vao muc tieu
  addToGoal: (id: number, amount: number, note?: string) =>
    api.post(`/goals/${id}/add`, { amount, note }).then((r) => r.data.data),
  // POST /api/goals/{id}/withdraw: Rut tien khoi muc tieu
  withdrawFromGoal: (id: number, amount: number) =>
    api.post(`/goals/${id}/withdraw`, { amount }).then((r) => r.data.data),
};

// ===== Debt =====
export const debtService = {
  // GET /api/debts: Danh sach khoan no
  list: () => api.get("/debts").then((r) => asArray<Debt>(r.data?.data?.items)),
  // GET /api/debts/{id}: Chi tiet khoan no
  get: (id: number) => api.get(`/debts/${id}`).then((r) => r.data.data.debt as Debt),
  // POST /api/debts: Tao khoan no
  create: (data: ApiBody<"/debts", "post">) =>
    api.post("/debts", data).then((r) => r.data.data.debt as Debt),
  // PUT /api/debts/{id}: Sua khoan no
  update: (id: number, data: ApiBody<"/debts/{id}", "put">) =>
    api.put(`/debts/${id}`, data).then((r) => r.data.data.debt as Debt),
  // DELETE /api/debts/{id}: Xoa khoan no
  remove: (id: number) => api.delete(`/debts/${id}`).then((r) => r.data),
  // POST /api/debts/{id}/pay: Tra / thu no
  pay: (
    id: number,
    data: ApiBody<"/debts/{id}/pay", "post">
  ) => api.post(`/debts/${id}/pay`, data).then((r) => r.data.data),
};

// ===== Template =====
export const templateService = {
  // GET /api/templates: Danh sach mau giao dich
  list: () =>
    api.get("/templates").then((r) => asArray<ExpenseTemplate>(r.data?.data?.items)),
  // GET /api/templates/{id}: Chi tiet mau
  get: (id: number) =>
    api.get(`/templates/${id}`).then((r) => r.data.data.template as ExpenseTemplate),
  // POST /api/templates: Tao mau giao dich
  create: (data: ApiBody<"/templates", "post">) =>
    api.post("/templates", data).then((r) => r.data.data.template as ExpenseTemplate),
  // PUT /api/templates/{id}: Sua mau
  update: (id: number, data: ApiBody<"/templates/{id}", "put">) =>
    api.put(`/templates/${id}`, data).then((r) => r.data.data.template as ExpenseTemplate),
  // DELETE /api/templates/{id}: Xoa mau
  remove: (id: number) => api.delete(`/templates/${id}`).then((r) => r.data),
  // POST /api/templates/{id}/use: Tao giao dich tu mau
  use: (id: number, data: ApiBody<"/templates/{id}/use", "post">) =>
    api.post(`/templates/${id}/use`, data).then((r) => r.data.data.transaction as Transaction),
};

// ===== Notification =====
export const notificationService = {
  // GET /api/notifications: Danh sach thong bao
  list: (page = 1, limit = 20, unread = false) =>
    api
      .get("/notifications", { params: { page, limit, unread } })
      .then((r) => r.data.data as PaginatedResult<Notification> & { unreadCount: number }),
  // GET /api/notifications/unread-count: So thong bao chua doc
  unreadCount: () =>
    api.get("/notifications/unread-count").then((r) => r.data.data.unreadCount as number),
  // PUT /api/notifications/{id}/read: Danh dau da doc
  markRead: (id: number) =>
    api.put(`/notifications/${id}/read`).then((r) => r.data),
  // PUT /api/notifications/mark-all-read: Danh dau tat ca da doc
  markAllRead: () => api.put("/notifications/mark-all-read").then((r) => r.data),
  // DELETE /api/notifications/{id}: Xoa thong bao
  remove: (id: number) => api.delete(`/notifications/${id}`).then((r) => r.data),
  // DELETE /api/notifications/read-all: Xoa moi thong bao da doc
  removeAllRead: () => api.delete("/notifications/read-all").then((r) => r.data),
  // GET /api/notifications/preferences: Cai dat thong bao
  preferences: () =>
    api.get("/notifications/preferences").then((r) => r.data.data.preferences as NotificationPreference),
  // PUT /api/notifications/preferences: Cap nhat cai dat thong bao (ke ca email bao cao)
  updatePreferences: (data: ApiBody<"/notifications/preferences", "put">) =>
    api
      .put("/notifications/preferences", data)
      .then((r) => r.data.data.preferences as NotificationPreference),
};
