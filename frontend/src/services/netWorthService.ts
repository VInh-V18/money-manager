/**
 * Goi API /api/net-worth: tai san rong, tai san / khoan vay ngoai vi.
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";
import type { ApiBody } from "@/types/api";

/** Tai san hay khoan no */
export type NetWorthKind = "asset" | "liability";
/** Nhom tai san / no (nhan tieng Viet: CATEGORY_LABEL ben duoi) */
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

/** 1 tai san / khoan no ngoai vi (nha, xe, vang...); valueUpdatedAt de nhac cap nhat gia tri */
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

/**
 * Tai san rong hien tai (theo tien te chinh): vi + tai san + cho vay chua thu - no khac - no chua tra trong muc No.
 * unconverted = loai tien chua co ty gia nen chua tinh duoc
 */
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

/** Trang tai san rong: so lieu hien tai, danh sach muc, lich su theo thang */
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
  // GET /api/net-worth: Tai san rong hien tai (vi + tai san + phai thu − khoan vay − no) + lich su 24 thang
  overview: () => api.get("/net-worth").then((r) => r.data.data as NetWorthOverview),
  // POST /api/net-worth/items: Them tai san / khoan vay ngoai vi (nha, xe, vang, co phieu, vay mua nha...)
  create: (data: ApiBody<"/net-worth/items", "post">) => api.post("/net-worth/items", data).then((r) => r.data.data.item as NetWorthItem),
  // PUT /api/net-worth/items/{id}: Cap nhat gia tri / thong tin
  update: (id: number, data: ApiBody<"/net-worth/items/{id}", "put">) =>
    api.put(`/net-worth/items/${id}`, data).then((r) => r.data.data.item as NetWorthItem),
  // DELETE /api/net-worth/items/{id}: Xoa tai san / khoan vay
  remove: (id: number) => api.delete(`/net-worth/items/${id}`).then(() => undefined),
};
