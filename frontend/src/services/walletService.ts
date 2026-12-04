import api from "@/lib/axios";
import { notifyWalletsChanged } from "@/lib/realtime";
import type { Wallet, Category, PaginatedResult, Transaction, WalletBalanceHistory, SharedWallet } from "@/types";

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

export interface WalletMemberInfo {
  id: number;
  walletId: number;
  userId: number;
  role: "editor" | "viewer";
  status: "pending" | "active";
  createdAt: string;
  user: { id: number; displayName: string; email: string; avatarUrl: string | null } | null;
}

export interface WalletInvitation {
  id: number;
  role: "editor" | "viewer";
  createdAt: string;
  wallet: Pick<Wallet, "id" | "name" | "currency" | "color" | "icon">;
  invitedBy: { id: number; displayName: string; email: string } | null;
}

export const walletService = {
  members: (id: number) =>
    api.get(`/wallets/${id}/members`).then((r) => r.data.data as { owner: WalletMemberInfo["user"]; members: WalletMemberInfo[] }),
  inviteMember: (id: number, email: string, role: "editor" | "viewer") =>
    api.post(`/wallets/${id}/members`, { email, role }).then((r) => r.data.data.member as WalletMemberInfo),
  updateMemberRole: (id: number, memberId: number, role: "editor" | "viewer") =>
    api.patch(`/wallets/${id}/members/${memberId}`, { role }).then((r) => r.data),
  removeMember: (id: number, memberId: number) =>
    api.delete(`/wallets/${id}/members/${memberId}`).then((r) => {
      notifyWalletsChanged({ action: "update", ids: [id] });
      return r.data;
    }),
  invitations: () => api.get("/wallets/shared/invitations").then((r) => r.data.data.items as WalletInvitation[]),
  respondInvitation: (memberId: number, accept: boolean) =>
    api.post(`/wallets/shared/invitations/${memberId}/${accept ? "accept" : "decline"}`).then((r) => {
      notifyWalletsChanged({ action: "update" });
      return r.data;
    }),
  categoriesOf: (id: number) => api.get(`/wallets/${id}/categories`).then((r) => r.data.data.categories as Category[]),

  reconcile: (
    id: number,
    data: { actualBalance: number; mode: "adjust" | "transaction"; categoryId?: number | null; note?: string | null; date?: string }
  ) =>
    api.post(`/wallets/${id}/reconcile`, data).then((r) => {
      notifyWalletsChanged({ action: "update", ids: [id] });
      return { ...(r.data.data as { reconciliation: WalletReconciliation }), message: r.data.message as string };
    }),

  reconciliations: (id: number) =>
    api.get(`/wallets/${id}/reconciliations`).then((r) => r.data.data.items as WalletReconciliation[]),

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

  get: (id: number) =>
    api.get(`/wallets/${id}`).then((r) => r.data.data.wallet as Wallet),

  create: (data: Partial<Wallet>) =>
    api.post("/wallets", data).then((r) => {
      const wallet = r.data.data.wallet as Wallet;
      notifyWalletsChanged({ action: "create", ids: [wallet.id] });
      return wallet;
    }),

  update: (id: number, data: Partial<Wallet>) =>
    api.put(`/wallets/${id}`, data).then((r) => {
      const wallet = r.data.data.wallet as Wallet;
      notifyWalletsChanged({ action: "update", ids: [wallet.id] });
      return wallet;
    }),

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

  history: (id: number, page = 1, limit = 20) =>
    api
      .get(`/wallets/${id}/history`, { params: { page, limit } })
      .then((r) => r.data.data as PaginatedResult<Transaction>),

  balanceHistory: (id: number, page = 1, limit = 20) =>
    api
      .get(`/wallets/${id}/balance-history`, { params: { page, limit } })
      .then((r) => r.data.data as PaginatedResult<WalletBalanceHistory>),
};

export const categoryService = {
  list: (type?: "income" | "expense") =>
    api
      .get("/categories", { params: type ? { type } : {} })
      .then((r) => r.data.data.categories as Category[]),

  get: (id: number) =>
    api.get(`/categories/${id}`).then((r) => r.data.data.category as Category),

  create: (data: Partial<Category>) =>
    api.post("/categories", data).then((r) => r.data.data.category as Category),

  update: (id: number, data: Partial<Category>) =>
    api.put(`/categories/${id}`, data).then((r) => r.data.data.category as Category),

  remove: (id: number) => api.delete(`/categories/${id}`).then((r) => r.data),
};
