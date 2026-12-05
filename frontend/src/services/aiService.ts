import api from "@/lib/axios";
import { API_BASE_URL } from "@/lib/env";
import { notifyTransactionsChanged } from "@/lib/realtime";
import { useAuthStore } from "@/stores/useAuthStore";

export type AiMode = "advisor" | "forecast" | "risk" | "budget" | "transaction_parser";
export type AiChatRole = "user" | "assistant";

export type AiActionKind = "create_transaction" | "transfer" | "goal_contribution" | "debt_payment" | "create_fixed_expense";
export type AiActionStatus = "pending" | "executed" | "cancelled" | "failed" | "expired";

export interface TransactionDraft {
  type: "income" | "expense";
  amount: number;
  description: string;
  transactionDate: string;
  walletId: number;
  categoryId: number | null;
  note?: string;
  merchant?: string;
  receiptUrl?: string;
  confidence?: number;
}

export interface AiAction {
  id: number;
  kind: AiActionKind;
  status: AiActionStatus;
  preview: {
    title: string;
    fields: Array<{ label: string; value: string }>;
    warnings: string[];
  };
  result: Record<string, unknown> | null;
  error: string | null;
  expiresAt: string;
  sessionId: number | null;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AiChatResponse {
  answer: string;
  mode: AiMode;
  model: string;
  sessionId: number | null;
  messageId?: number;
  usage?: AiUsage | null;
  toolsUsed?: Array<{ name: string; ok: boolean }>;
  actions?: AiAction[];
}

export type AiStreamEvent =
  | { type: "session"; sessionId: number }
  | { type: "text"; delta: string }
  | { type: "tool_start"; id: string; name: string; label: string; args?: Record<string, unknown> }
  | { type: "tool_end"; id: string; name: string; ok: boolean; summary?: string }
  | { type: "action"; action: AiAction }
  | ({ type: "done" } & AiChatResponse)
  | { type: "error"; status: number; message: string };

export interface AiStatus {
  enabled: boolean;
  provider: string;
  model: string;
  dailyLimit: number;
  usedToday: number;
}

export interface AiChatSession {
  id: number;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiChatMessage {
  id: number;
  sessionId: number;
  role: AiChatRole;
  content: string;
  createdAt: string;
  metadata?: {
    model?: string;
    mode?: AiMode;
    toolsUsed?: Array<{ name: string; ok: boolean }>;
    actionIds?: number[];
  } | null;
}

export interface AiChatSessionDetail {
  session: AiChatSession;
  messages: AiChatMessage[];
  actions: AiAction[];
}

export interface AiFinancialContext {
  generatedAt: string;
  totals: {
    totalBalance: number;
    cashflow30: { income: number; expense: number; net: number; transactionCount: number };
    cashflow90: { income: number; expense: number; net: number; transactionCount: number };
  };
  wallets: Array<{ id: number; name: string; balance: number; type: string }>;
  budgets: Array<{ id: number; name: string; amount: number; spent: number; remaining: number; usedPercent: number }>;
  debts: Array<{ id: number; personName: string; type: string; amount: number; paidAmount: number; remaining: number; status: string }>;
  goals: Array<{ id: number; name: string; targetAmount: number; currentAmount: number; remaining: number; status: string }>;
}

export interface AiSpendingTotalResponse {
  fromDate: string;
  toDate: string;
  total: number;
  count: number;
}

export interface AiReceiptOcrResponse {
  type: "income" | "expense";
  amount: number;
  description: string;
  transactionDate: string;
  note: string;
  categoryName: string;
}

export interface AiClassificationResponse {
  type: "income" | "expense";
  category: { id: number; name: string; type: "income" | "expense"; icon: string; color: string } | null;
  confidence: number;
  reason: string;
}

export type AiMemoryCategory = "preference" | "goal" | "fact";

export interface AiMemory {
  id: number;
  content: string;
  category: AiMemoryCategory;
  source: "user" | "agent";
  createdAt: string;
  updatedAt: string;
}

export class AiStreamError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.status = status;
  }
}

/** Doc SSE tu fetch response, goi onEvent cho moi su kien */
const readEvents = async (res: Response, onEvent: (e: AiStreamEvent) => void) => {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const flush = (raw: string) => {
    const data = raw
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trimStart())
      .join("\n");
    if (!data) return;
    try {
      onEvent(JSON.parse(data) as AiStreamEvent);
    } catch {
      /* bo qua dong hong */
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      flush(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 2);
    }
  }
  if (buffer.trim()) flush(buffer);
};

/**
 * Chat stream qua SSE. Dung fetch (axios khong stream duoc trong trinh duyet).
 * Neu access token het han: goi 1 request axios de interceptor tu refresh, roi thu lai.
 */
const chatStream = async (
  body: { message: string; mode: AiMode; sessionId?: number | null },
  onEvent: (e: AiStreamEvent) => void,
  signal?: AbortSignal
) => {
  const doFetch = () =>
    fetch(`${API_BASE_URL}/ai/chat/stream`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        Authorization: `Bearer ${useAuthStore.getState().accessToken ?? ""}`,
      },
      body: JSON.stringify({ ...body, sessionId: body.sessionId ?? null }),
      signal,
    });

  let res = await doFetch();
  if (res.status === 401) {
    await api.get("/auth/me"); // kich hoat refresh token trong interceptor
    res = await doFetch();
  }
  if (!res.ok || !res.body) {
    const payload = await res.json().catch(() => ({}));
    throw new AiStreamError(payload?.message || `AI lỗi (HTTP ${res.status})`, res.status);
  }
  await readEvents(res, onEvent);
};

export const aiService = {
  status: () => api.get("/ai/status").then((r) => r.data.data as AiStatus),
  context: () => api.get("/ai/context").then((r) => r.data.data as AiFinancialContext),
  chat: (message: string, mode: AiMode = "advisor", sessionId?: number | null) =>
    api.post("/ai/chat", { message, mode, sessionId: sessionId ?? null }).then((r) => r.data.data as AiChatResponse),
  chatStream,

  // Hanh dong AI de xuat
  confirmAction: (id: number) =>
    api.post(`/ai/actions/${id}/confirm`).then((r) => {
      const action = r.data.data.action as AiAction;
      const txId = action.result?.transactionId;
      notifyTransactionsChanged({ action: "create", ids: typeof txId === "number" ? [txId] : undefined });
      return action;
    }),
  cancelAction: (id: number) => api.post(`/ai/actions/${id}/cancel`).then((r) => r.data.data.action as AiAction),

  // Chat session management
  listSessions: (page = 1, limit = 20) =>
    api.get("/ai/sessions", { params: { page, limit } }).then((r) => r.data.data as { total: number; page: number; items: AiChatSession[] }),
  getSession: (id: number) => api.get(`/ai/sessions/${id}`).then((r) => r.data.data as AiChatSessionDetail),
  deleteSession: (id: number) => api.delete(`/ai/sessions/${id}`).then((r) => r.data.data as { deleted: boolean }),

  // Bo nho dai han cua tro ly
  listMemories: () => api.get("/ai/memories").then((r) => r.data.data.items as AiMemory[]),
  addMemory: (content: string, category: AiMemoryCategory = "fact") =>
    api.post("/ai/memories", { content, category }).then((r) => r.data.data.memory as AiMemory),
  deleteMemory: (id: number) => api.delete(`/ai/memories/${id}`).then(() => true),
  clearMemories: () => api.delete("/ai/memories").then((r) => r.data.data as { deleted: number }),

  classify: (text: string, type?: "income" | "expense", context: { amount?: number; walletId?: number } = {}) =>
    api.post("/ai/classify", { text, type, ...context }).then((r) => r.data.data as AiClassificationResponse),
  spendingTotal: () => api.get("/ai/spending-total").then((r) => r.data.data as AiSpendingTotalResponse),
  /** Cau noi / go nhanh -> the xac nhan (chua ghi gi) */
  draftText: (text: string) =>
    api.post("/ai/drafts/text", { text }).then((r) => r.data.data as { action: AiAction; draft: TransactionDraft }),

  /** Anh hoa don -> the xac nhan kem anh (chua ghi gi) */
  draftReceipt: (file: File, walletId?: number) => {
    const form = new FormData();
    form.append("receipt", file);
    if (walletId) form.append("walletId", String(walletId));
    return api
      .post("/ai/drafts/receipt", form, { timeout: 90_000 })
      .then((r) => r.data.data as { action: AiAction; draft: TransactionDraft });
  },

  scanReceipt: (file: File) => {
    const form = new FormData();
    form.append("receipt", file);
    return api.post("/transactions/receipt/ocr", form).then((r) => r.data.data as AiReceiptOcrResponse);
  },
};
