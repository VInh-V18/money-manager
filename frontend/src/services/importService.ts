/**
 * Goi API /api/imports: nhap sao ke ngan hang (xem truoc roi ghi).
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";
import { notifyTransactionsChanged, notifyWalletsChanged } from "@/lib/realtime";

/** 1 dong sao ke sau khi doc; duplicateOfId = trung voi giao dich da co; selected = co nhap dong nay khong */
export interface StatementRow {
  line: number;
  date: string;
  type: "income" | "expense";
  amount: number;
  description: string;
  reference: string | null;
  categoryId: number | null;
  /** null + co danh muc = nguoi dung tu chon o buoc xem truoc -> he thong hoc lai */
  categorySource: "rule" | "history" | "keyword" | "ai" | null;
  duplicateOfId: number | null;
  selected: boolean;
}

/** Ket qua doc file sao ke (chua ghi gi): ngan hang nhan dien duoc, cac dong, dong loi, thong ke */
export interface StatementPreview {
  bank: string;
  bankLabel: string;
  currency: string;
  rows: StatementRow[];
  errors: Array<{ line: number; reason: string }>;
  stats: { total: number; income: number; expense: number; duplicates: number; categorized: number };
}

export const importService = {
  previewStatement: (file: File, walletId: number, useAi: boolean) => {
    const fd = new FormData();
    fd.append("walletId", String(walletId));
    fd.append("useAi", String(useAi));
    fd.append("file", file);
    return api
      .post("/imports/statement/preview", fd, { headers: { "Content-Type": "multipart/form-data" }, timeout: 120_000 })
      .then((r) => r.data.data as StatementPreview);
  },

  // POST /api/imports/statement/commit: Nhap cac dong sao ke da chon
  commitStatement: (walletId: number, bank: string, rows: StatementRow[]) =>
    api
      .post("/imports/statement/commit", {
        walletId,
        bank,
        rows: rows.map(({ line, date, type, amount, description, reference, categoryId, categorySource }) => ({
          line,
          date,
          type,
          amount,
          description,
          reference,
          categoryId,
          learn: Boolean(categoryId && description && categorySource === null),
        })),
      }, { timeout: 120_000 })
      .then((r) => {
        notifyTransactionsChanged({ action: "create" });
        notifyWalletsChanged({ action: "update", ids: [walletId] });
        return { ...(r.data.data as { imported: number; skipped: number; failed: number }), message: r.data.message as string };
      }),
};
