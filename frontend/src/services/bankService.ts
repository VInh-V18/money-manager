import api from "@/lib/axios";
import type { ApiBody, ApiQuery } from "@/types/api";

export type BankProvider = "sepay" | "casso";
export type BankEventStatus = "imported" | "matched" | "ignored" | "failed";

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
  list: () => api.get("/bank-connections").then((r) => r.data.data.connections as BankConnection[]),
  create: (data: ApiBody<"/bank-connections", "post">) => api.post("/bank-connections", data).then((r) => r.data.data as BankSecret),
  update: (id: number, data: ApiBody<"/bank-connections/{id}", "put">) =>
    api.put(`/bank-connections/${id}`, data).then((r) => r.data.data.connection as BankConnection),
  rotate: (id: number) => api.post(`/bank-connections/${id}/rotate-token`).then((r) => r.data.data as BankSecret),
  remove: (id: number) => api.delete(`/bank-connections/${id}`).then(() => undefined),
  events: (id: number, query: ApiQuery<"/bank-connections/{id}/events"> = {}) =>
    api.get(`/bank-connections/${id}/events`, { params: query }).then((r) => r.data.data.events as BankEvent[]),
  retry: (id: number, eventId: number) =>
    api.post(`/bank-connections/${id}/events/${eventId}/retry`).then((r) => ({
      ...(r.data.data as { status: BankEventStatus; transactionId?: number | null }),
      message: r.data.message as string,
    })),
};
