/**
 * Goi API VietQR: tai khoan nhan tien, ma QR nhan tien / thu no, chia tien nhom.
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";
import type { ApiBody } from "@/types/api";
import { notifyTransactionsChanged, notifyWalletsChanged } from "@/lib/realtime";

/** Ngan hang ho tro VietQR (bin = ma ngan hang trong chuan NAPAS) */
export interface VietQrBank {
  bin: string;
  code: string;
  name: string;
}

/** Tai khoan nhan tien cua nguoi dung (de tao ma QR) */
export interface ReceivingAccount {
  id: number;
  bankBin: string;
  bankCode: string | null;
  bankName: string;
  accountNumber: string;
  accountName: string | null;
  isDefault: boolean;
}

/** Ma QR da tao: payload = chuoi chuan VietQR, dataUrl = anh QR; paymentCode = ma noi dung de doi chieu khi tien ve */
export interface VietQr {
  payload: string;
  dataUrl: string;
  amount: number | null;
  message: string | null;
  account: ReceivingAccount;
  debtId?: number;
  paymentCode?: string;
}

/** 1 nguoi trong lan chia hoa don (moi nguoi = 1 khoan cho vay trong muc No) */
export interface BillSplitParticipant {
  debtId: number;
  name: string;
  phone: string | null;
  amount: number;
  paidAmount: number;
  status: "active" | "paid" | "overdue";
  paymentCode: string | null;
}

/** 1 lan chia hoa don: tong tien, phan cua minh, da thu / con phai thu */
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
  // GET /api/bank-accounts/banks: Danh sach ngan hang ho tro VietQR (ma BIN)
  banks: () => api.get("/bank-accounts/banks").then((r) => r.data.data.banks as VietQrBank[]),
  // GET /api/bank-accounts: Tai khoan nhan tien (tao ma VietQR)
  accounts: () => api.get("/bank-accounts").then((r) => r.data.data.accounts as ReceivingAccount[]),
  // POST /api/bank-accounts: Them tai khoan nhan tien
  addAccount: (data: ApiBody<"/bank-accounts", "post">) => api.post("/bank-accounts", data).then((r) => r.data.data.account as ReceivingAccount),
  // PUT /api/bank-accounts/{id}: Sua ten chu tai khoan / dat lam mac dinh
  updateAccount: (id: number, data: ApiBody<"/bank-accounts/{id}", "put">) =>
    api.put(`/bank-accounts/${id}`, data).then((r) => r.data.data.account as ReceivingAccount),
  // DELETE /api/bank-accounts/{id}: Xoa tai khoan nhan tien
  removeAccount: (id: number) => api.delete(`/bank-accounts/${id}`).then(() => undefined),
  // POST /api/bank-accounts/qr: Tao ma VietQR nhan tien (so tien + noi dung tuy chon)
  receiveQr: (data: ApiBody<"/bank-accounts/qr", "post">) => api.post("/bank-accounts/qr", data).then((r) => r.data.data as VietQr),
  // GET /api/debts/{id}/qr: Ma VietQR de nguoi no chuyen tra phan con lai (kem ma doi soat tu gach no)
  debtQr: (debtId: number, accountId?: number) =>
    api.get(`/debts/${debtId}/qr`, { params: accountId ? { accountId } : {} }).then((r) => r.data.data as VietQr),

  // GET /api/bill-splits: Cac lan chia tien nhom + tien do thu
  splits: () => api.get("/bill-splits").then((r) => r.data.data.splits as BillSplit[]),
  // POST /api/bill-splits: Chia hoa don: 1 giao dich chi tong + khoan no cho tung nguoi
  createSplit: (data: ApiBody<"/bill-splits", "post">) =>
    api.post("/bill-splits", data).then((r) => {
      const split = r.data.data.split as BillSplit;
      notifyTransactionsChanged({ action: "create", ids: split.transactionId ? [split.transactionId] : [] });
      notifyWalletsChanged({ action: "update", ids: [split.walletId] });
      return split;
    }),
  // DELETE /api/bill-splits/{id}: Xoa lan chia tien (khi chua ai tra)
  removeSplit: (split: BillSplit) =>
    api.delete(`/bill-splits/${split.id}`).then(() => {
      notifyTransactionsChanged({ action: "delete", ids: split.transactionId ? [split.transactionId] : [] });
      notifyWalletsChanged({ action: "update", ids: [split.walletId] });
    }),
};
