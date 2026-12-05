import api from "@/lib/axios";
import type { ApiBody } from "@/types/api";
import { notifyTransactionsChanged } from "@/lib/realtime";

export type RuleMatchType = "contains" | "starts_with" | "exact";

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
  list: (source?: "user" | "learned") =>
    api.get("/category-rules", { params: source ? { source } : {} }).then((r) => r.data.data.rules as CategoryRule[]),
  create: (data: ApiBody<"/category-rules", "post">) =>
    api.post("/category-rules", data).then((r) => r.data.data.rule as CategoryRule),
  update: (id: number, data: ApiBody<"/category-rules/{id}", "put">) =>
    api.put(`/category-rules/${id}`, data).then((r) => r.data.data.rule as CategoryRule),
  remove: (id: number) => api.delete(`/category-rules/${id}`).then(() => undefined),
  clearLearned: () => api.delete("/category-rules/learned").then((r) => r.data.data as { deleted: number }),
  test: (data: ApiBody<"/category-rules/test", "post">) =>
    api.post("/category-rules/test", data).then((r) => r.data.data.match as RuleMatch | null),
  apply: (data: ApiBody<"/category-rules/apply", "post">) =>
    api.post("/category-rules/apply", data).then((r) => {
      const result = r.data.data as { scanned: number; updated: number; dryRun: boolean };
      if (!result.dryRun && result.updated) notifyTransactionsChanged({ action: "update" });
      return { ...result, message: r.data.message as string };
    }),
};
