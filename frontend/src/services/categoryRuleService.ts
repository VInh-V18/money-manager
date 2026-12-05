/**
 * Goi API /api/category-rules: quy tac tu phan loai giao dich.
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";
import type { ApiBody } from "@/types/api";
import { notifyTransactionsChanged } from "@/lib/realtime";

/** Cach so mo ta giao dich voi mau: chua / bat dau bang / trung khop */
export type RuleMatchType = "contains" | "starts_with" | "exact";

/** Quy tac tu phan loai: mo ta khop mau (va trong khoang tien / dung vi) -> gan danh muc. source learned = he thong tu hoc */
export interface CategoryRule {
  id: number;
  categoryId: number;
  category?: { id: number; name: string; icon: string; color: string };
  type: "income" | "expense";
  matchType: RuleMatchType;
  pattern: string;
  label: string | null;
  minAmount: number | null;
  maxAmount: number | null;
  walletId: number | null;
  priority: number;
  source: "user" | "learned";
  isActive: boolean;
  hitCount: number;
  lastHitAt: string | null;
  createdAt: string;
}

/** Quy tac khop voi 1 mo ta dang thu */
export interface RuleMatch {
  ruleId: number;
  categoryId: number;
  type: "income" | "expense";
  source: "user" | "learned";
  category: { id: number; name: string; type: string; icon: string; color: string };
}

export const MATCH_TYPE_LABEL: Record<RuleMatchType, string> = {
  contains: "chứa",
  starts_with: "bắt đầu bằng",
  exact: "đúng bằng",
};

export const categoryRuleService = {
  // GET /api/category-rules: Danh sach quy tac tu phan loai (tu dat + tu hoc)
  list: (source?: "user" | "learned") =>
    api.get("/category-rules", { params: source ? { source } : {} }).then((r) => r.data.data.rules as CategoryRule[]),
  // POST /api/category-rules: Them quy tac: mo ta chua/bat dau/dung bang tu khoa -> danh muc
  create: (data: ApiBody<"/category-rules", "post">) =>
    api.post("/category-rules", data).then((r) => r.data.data.rule as CategoryRule),
  // PUT /api/category-rules/{id}: Sua quy tac (sua quy tac tu hoc -> thanh quy tac cua toi)
  update: (id: number, data: ApiBody<"/category-rules/{id}", "put">) =>
    api.put(`/category-rules/${id}`, data).then((r) => r.data.data.rule as CategoryRule),
  // DELETE /api/category-rules/{id}: Xoa quy tac
  remove: (id: number) => api.delete(`/category-rules/${id}`).then(() => undefined),
  // DELETE /api/category-rules/learned: Xoa moi quy tac tu hoc
  clearLearned: () => api.delete("/category-rules/learned").then((r) => r.data.data as { deleted: number }),
  // POST /api/category-rules/test: Thu mot mo ta: quy tac nao khop, ra danh muc nao
  test: (data: ApiBody<"/category-rules/test", "post">) =>
    api.post("/category-rules/test", data).then((r) => r.data.data.match as RuleMatch | null),
  // POST /api/category-rules/apply: Ap dung quy tac cho giao dich chua co danh muc (co che do xem truoc)
  apply: (data: ApiBody<"/category-rules/apply", "post">) =>
    api.post("/category-rules/apply", data).then((r) => {
      const result = r.data.data as { scanned: number; updated: number; dryRun: boolean };
      if (!result.dryRun && result.updated) notifyTransactionsChanged({ action: "update" });
      return { ...result, message: r.data.message as string };
    }),
};
