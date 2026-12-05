/**
 * Goi API /api/wallets va /api/categories: vi, chuyen tien, doi soat, vi chia se, danh muc.
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";
import type { ApiBody } from "@/types/api";
import { notifyWalletsChanged } from "@/lib/realtime";
import type { Wallet, Category, PaginatedResult, Transaction, WalletBalanceHistory, SharedWallet } from "@/types";

/** 1 lan doi soat so du vi voi thuc te: matched = khop san; adjust = sua so du; transaction = ghi chenh lech thanh giao dich */
export interface WalletReconciliation {
  id: number;
  walletId: number;
  previousBalance: string | number;
  actualBalance: string | number;
  difference: string | number;
  mode: "matched" | "adjust" | "transaction";
  transactionId: number | null;
  note: string | null;
  reconciledAt: string;
  createdAt: string;
}

/** Thanh vien vi chung: editor duoc ghi giao dich, viewer chi xem; pending = chua chap nhan loi moi */
export interface WalletMemberInfo {
  id: number;
  walletId: number;
  userId: number;
  role: "editor" | "viewer";
  status: "pending" | "active";
  createdAt: string;
  user: { id: number; displayName: string; email: string; avatarUrl: string | null } | null;
}

/** Loi moi tham gia vi chung dang cho nguoi dung tra loi */
export interface WalletInvitation {
  id: number;
  role: "editor" | "viewer";
  createdAt: string;
  wallet: Pick<Wallet, "id" | "name" | "currency" | "color" | "icon">;
  invitedBy: { id: number; displayName: string; email: string } | null;
}

export const walletService = {
  // GET /api/wallets/{id}/members: Thanh vien vi chung
  members: (id: number) =>
    api.get(`/wallets/${id}/members`).then((r) => r.data.data as { owner: WalletMemberInfo["user"]; members: WalletMemberInfo[] }),
  // POST /api/wallets/{id}/members: Moi thanh vien vao vi chung
  inviteMember: (id: number, email: string, role: ApiBody<"/wallets/{id}/members", "post">["role"]) =>
    api.post(`/wallets/${id}/members`, { email, role }).then((r) => r.data.data.member as WalletMemberInfo),
  // PATCH /api/wallets/{id}/members/{memberId}: Doi vai tro thanh vien
  updateMemberRole: (id: number, memberId: number, role: "editor" | "viewer") =>
    api.patch(`/wallets/${id}/members/${memberId}`, { role }).then((r) => r.data),
  // DELETE /api/wallets/{id}/members/{memberId}: Go thanh vien / roi vi chung
  removeMember: (id: number, memberId: number) =>
    api.delete(`/wallets/${id}/members/${memberId}`).then((r) => {
      notifyWalletsChanged({ action: "update", ids: [id] });
      return r.data;
    }),
  // GET /api/wallets/shared/invitations: Loi moi vi chung dang cho
  invitations: () => api.get("/wallets/shared/invitations").then((r) => r.data.data.items as WalletInvitation[]),
  // POST /api/wallets/shared/invitations/{memberId}/accept | decline: tra loi loi moi vi chung
  respondInvitation: (memberId: number, accept: boolean) =>
    api.post(`/wallets/shared/invitations/${memberId}/${accept ? "accept" : "decline"}`).then((r) => {
      notifyWalletsChanged({ action: "update" });
      return r.data;
    }),
  // GET /api/wallets/{id}/categories: Danh muc dung duoc trong vi chung
  categoriesOf: (id: number) => api.get(`/wallets/${id}/categories`).then((r) => r.data.data.categories as Category[]),

  // POST /api/wallets/{id}/reconcile: Doi soat so du thuc te, tao giao dich dieu chinh
  reconcile: (
    id: number,
    data: ApiBody<"/wallets/{id}/reconcile", "post">
  ) =>
    api.post(`/wallets/${id}/reconcile`, data).then((r) => {
      notifyWalletsChanged({ action: "update", ids: [id] });
      return { ...(r.data.data as { reconciliation: WalletReconciliation }), message: r.data.message as string };
    }),

  // GET /api/wallets/{id}/reconciliations: Lich su doi soat
  reconciliations: (id: number) =>
    api.get(`/wallets/${id}/reconciliations`).then((r) => r.data.data.items as WalletReconciliation[]),

  // GET /api/wallets: Danh sach vi + tong so du quy doi
  list: () =>
    api.get("/wallets").then((r) => r.data.data as {
        wallets: Wallet[];
        totalBalance: number;
        baseCurrency?: string;
        balancesByCurrency?: Record<string, number>;
        unconverted?: string[];
        ratesAsOf?: string | null;
        sharedWallets?: SharedWallet[];
      }),

  // GET /api/wallets/{id}: Chi tiet vi
  get: (id: number) =>
    api.get(`/wallets/${id}`).then((r) => r.data.data.wallet as Wallet),

  // POST /api/wallets: Tao vi
  create: (data: Partial<Wallet>) =>
    api.post("/wallets", data).then((r) => {
      const wallet = r.data.data.wallet as Wallet;
      notifyWalletsChanged({ action: "create", ids: [wallet.id] });
      return wallet;
    }),

  // PUT /api/wallets/{id}: Sua vi
  update: (id: number, data: Partial<Wallet>) =>
    api.put(`/wallets/${id}`, data).then((r) => {
      const wallet = r.data.data.wallet as Wallet;
      notifyWalletsChanged({ action: "update", ids: [wallet.id] });
      return wallet;
    }),

  // DELETE /api/wallets/{id}: Xoa vi (chi khi chua co giao dich)
  remove: (id: number) =>
    api.delete(`/wallets/${id}`).then((r) => {
      notifyWalletsChanged({ action: "delete", ids: [id] });
      return r.data;
    }),

  transfer: (data: {
    fromWalletId: number;
    toWalletId: number;
    amount: number;
    fee?: number;
    toAmount?: number;
    transferDate: string;
    note?: string;
  }) => api.post("/wallets/transfer", data).then((r) => {
    notifyWalletsChanged({ action: "transfer", ids: [data.fromWalletId, data.toWalletId] });
    return r.data.data;
  }),

  // GET /api/wallets/{id}/history: Lich su giao dich cua vi
  history: (id: number, page = 1, limit = 20) =>
    api
      .get(`/wallets/${id}/history`, { params: { page, limit } })
      .then((r) => r.data.data as PaginatedResult<Transaction>),

  // GET /api/wallets/{id}/balance-history: Lich su bien dong so du
  balanceHistory: (id: number, page = 1, limit = 20) =>
    api
      .get(`/wallets/${id}/balance-history`, { params: { page, limit } })
      .then((r) => r.data.data as PaginatedResult<WalletBalanceHistory>),
};

export const categoryService = {
  // GET /api/categories: Danh sach danh muc
  list: (type?: "income" | "expense") =>
    api
      .get("/categories", { params: type ? { type } : {} })
      .then((r) => r.data.data.categories as Category[]),

  // GET /api/categories/{id}: Chi tiet danh muc
  get: (id: number) =>
    api.get(`/categories/${id}`).then((r) => r.data.data.category as Category),

  // POST /api/categories: Tao danh muc
  create: (data: Partial<Category>) =>
    api.post("/categories", data).then((r) => r.data.data.category as Category),

  // PUT /api/categories/{id}: Sua danh muc
  update: (id: number, data: Partial<Category>) =>
    api.put(`/categories/${id}`, data).then((r) => r.data.data.category as Category),

  // DELETE /api/categories/{id}: Xoa danh muc
  remove: (id: number) => api.delete(`/categories/${id}`).then((r) => r.data),
};
