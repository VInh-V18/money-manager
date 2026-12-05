import api from "@/lib/axios";
import type { ApiBody } from "@/types/api";

export type NetWorthKind = "asset" | "liability";
export type NetWorthCategory =
  | "real_estate"
  | "vehicle"
  | "investment"
  | "gold"
  | "savings"
  | "other_asset"
  | "mortgage"
  | "loan"
  | "credit_card"
  | "other_liability";

export interface NetWorthItem {
  id: number;
  kind: NetWorthKind;
  category: NetWorthCategory;
  name: string;
  currency: string;
  value: number;
  note: string | null;
  isActive: boolean;
  valueUpdatedAt: string | null;
  createdAt: string;
}

export interface NetWorthCurrent {
  currency: string;
  wallets: number;
  assets: number;
  receivables: number;
  liabilities: number;
  payables: number;
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
  byCategory: Partial<Record<NetWorthCategory, number>>;
  unconverted: string[];
  ratesAsOf: string | null;
}

export interface NetWorthOverview {
  current: NetWorthCurrent;
  items: NetWorthItem[];
  history: Array<{ month: string; netWorth: number; totalAssets: number; totalLiabilities: number }>;
}

export const CATEGORY_LABEL: Record<NetWorthCategory, string> = {
  real_estate: "Bất động sản",
  vehicle: "Xe cộ",
  investment: "Đầu tư (cổ phiếu, quỹ…)",
  gold: "Vàng",
  savings: "Sổ tiết kiệm",
  other_asset: "Tài sản khác",
  mortgage: "Vay mua nhà",
  loan: "Khoản vay",
  credit_card: "Dư nợ thẻ tín dụng",
  other_liability: "Khoản nợ khác",
};

export const ASSET_CATEGORIES: NetWorthCategory[] = ["real_estate", "vehicle", "investment", "gold", "savings", "other_asset"];
export const LIABILITY_CATEGORIES: NetWorthCategory[] = ["mortgage", "loan", "credit_card", "other_liability"];

export const netWorthService = {
  overview: () => api.get("/net-worth").then((r) => r.data.data as NetWorthOverview),
  create: (data: ApiBody<"/net-worth/items", "post">) => api.post("/net-worth/items", data).then((r) => r.data.data.item as NetWorthItem),
  update: (id: number, data: ApiBody<"/net-worth/items/{id}", "put">) =>
    api.put(`/net-worth/items/${id}`, data).then((r) => r.data.data.item as NetWorthItem),
  remove: (id: number) => api.delete(`/net-worth/items/${id}`).then(() => undefined),
};
