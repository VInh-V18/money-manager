import api from "@/lib/axios";
import type { ApiBody } from "@/types/api";
import { notifyTransactionsChanged, notifyWalletsChanged } from "@/lib/realtime";

export interface VietQrBank {
  bin: string;
  code: string;
  name: string;
}

export interface ReceivingAccount {
  id: number;
  bankBin: string;
  bankCode: string | null;
  bankName: string;
  accountNumber: string;
  accountName: string | null;
  isDefault: boolean;
}

export interface VietQr {
  payload: string;
  dataUrl: string;
  amount: number | null;
  message: string | null;
  account: ReceivingAccount;
  debtId?: number;
  paymentCode?: string;
}

export interface BillSplitParticipant {
  debtId: number;
  name: string;
  phone: string | null;
  amount: number;
  paidAmount: number;
  status: "active" | "paid" | "overdue";
  paymentCode: string | null;
}

export interface BillSplit {
  id: number;
  title: string;
  walletId: number;
  transactionId: number | null;
  totalAmount: number;
  myShare: number;
  splitDate: string;
  note: string | null;
  owed: number;
  collected: number;
  settled: boolean;
  participants: BillSplitParticipant[];
  createdAt: string;
}

export const vietQrService = {
  banks: () => api.get("/bank-accounts/banks").then((r) => r.data.data.banks as VietQrBank[]),
  accounts: () => api.get("/bank-accounts").then((r) => r.data.data.accounts as ReceivingAccount[]),
  addAccount: (data: ApiBody<"/bank-accounts", "post">) => api.post("/bank-accounts", data).then((r) => r.data.data.account as ReceivingAccount),
  updateAccount: (id: number, data: ApiBody<"/bank-accounts/{id}", "put">) =>
    api.put(`/bank-accounts/${id}`, data).then((r) => r.data.data.account as ReceivingAccount),
  removeAccount: (id: number) => api.delete(`/bank-accounts/${id}`).then(() => undefined),
  receiveQr: (data: ApiBody<"/bank-accounts/qr", "post">) => api.post("/bank-accounts/qr", data).then((r) => r.data.data as VietQr),
  debtQr: (debtId: number, accountId?: number) =>
    api.get(`/debts/${debtId}/qr`, { params: accountId ? { accountId } : {} }).then((r) => r.data.data as VietQr),

  splits: () => api.get("/bill-splits").then((r) => r.data.data.splits as BillSplit[]),
  createSplit: (data: ApiBody<"/bill-splits", "post">) =>
    api.post("/bill-splits", data).then((r) => {
      const split = r.data.data.split as BillSplit;
      notifyTransactionsChanged({ action: "create", ids: split.transactionId ? [split.transactionId] : [] });
      notifyWalletsChanged({ action: "update", ids: [split.walletId] });
      return split;
    }),
  removeSplit: (split: BillSplit) =>
    api.delete(`/bill-splits/${split.id}`).then(() => {
      notifyTransactionsChanged({ action: "delete", ids: split.transactionId ? [split.transactionId] : [] });
      notifyWalletsChanged({ action: "update", ids: [split.walletId] });
    }),
};
