/**
 * Goi API /api/bank-connections: ket noi SePay / Casso nhan bien dong so du tu dong.
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";
import type { ApiBody, ApiQuery } from "@/types/api";

/** Dich vu bao bien dong so du gui webhook ve backend */
export type BankProvider = "sepay" | "casso";
/** imported = da tao giao dich; matched = trung voi giao dich nhap tay; ignored = so tai khoan chua gan vi; failed = loi */
export type BankEventStatus = "imported" | "matched" | "ignored" | "failed";

/** 1 ket noi ngan hang: tokenHint chi la vai ky tu cuoi cua token (token day du chi hien 1 lan khi tao) */
export interface BankConnection {
  id: number;
  provider: BankProvider;
  name: string;
  tokenHint: string;
  walletId: number | null;
  accountMap: Array<{ accountNumber: string; walletId: number }>;
  autoCategorize: boolean;
  matchManual: boolean;
  notify: boolean;
  isActive: boolean;
  eventCount: number;
  lastEventAt: string | null;
  lastError: string | null;
  createdAt: string;
}

/** 1 bien dong so du nhan tu webhook */
export interface BankEvent {
  id: number;
  externalId: string;
  accountNumber: string | null;
  bankName: string | null;
  type: "income" | "expense";
  amount: number;
  description: string | null;
  reference: string | null;
  balanceAfter: number | null;
  occurredDate: string;
  occurredTime: string | null;
  status: BankEventStatus;
  walletId: number | null;
  transactionId: number | null;
  error: string | null;
  createdAt: string;
}

/** URL webhook chi tra ve 1 lan (luc tao / doi token) */
export interface BankSecret {
  connection: BankConnection;
  token: string;
  webhookUrl: string;
}

export const BANK_PROVIDER_LABEL: Record<BankProvider, string> = { sepay: "SePay", casso: "Casso" };

export const bankService = {
  // GET /api/bank-connections: Ket noi ngan hang (SePay/Casso) tu ghi giao dich
  list: () => api.get("/bank-connections").then((r) => r.data.data.connections as BankConnection[]),
  // POST /api/bank-connections: Tao ket noi: tra URL webhook bi mat (chi hien mot lan)
  create: (data: ApiBody<"/bank-connections", "post">) => api.post("/bank-connections", data).then((r) => r.data.data as BankSecret),
  // PUT /api/bank-connections/{id}: Sua ket noi: vi nhan, gan tai khoan -> vi, tu phan loai, thong bao
  update: (id: number, data: ApiBody<"/bank-connections/{id}", "put">) =>
    api.put(`/bank-connections/${id}`, data).then((r) => r.data.data.connection as BankConnection),
  // POST /api/bank-connections/{id}/rotate-token: Doi URL webhook (URL cu het hieu luc ngay)
  rotate: (id: number) => api.post(`/bank-connections/${id}/rotate-token`).then((r) => r.data.data as BankSecret),
  // DELETE /api/bank-connections/{id}: Xoa ket noi (giu nguyen giao dich da ghi)
  remove: (id: number) => api.delete(`/bank-connections/${id}`).then(() => undefined),
  // GET /api/bank-connections/{id}/events: Bien dong so du da nhan + trang thai ghi
  events: (id: number, query: ApiQuery<"/bank-connections/{id}/events"> = {}) =>
    api.get(`/bank-connections/${id}/events`, { params: query }).then((r) => r.data.data.events as BankEvent[]),
  // POST /api/bank-connections/{id}/events/{eventId}/retry: Ghi lai bien dong loi / chua gan vi
  retry: (id: number, eventId: number) =>
    api.post(`/bank-connections/${id}/events/${eventId}/retry`).then((r) => ({
      ...(r.data.data as { status: BankEventStatus; transactionId?: number | null }),
      message: r.data.message as string,
    })),
};
