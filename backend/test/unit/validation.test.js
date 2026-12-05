/**
 * Kiem thu don vi (unit, ham thuan; bo test van can DB vi global-setup tao schema): validations.
 */

import { describe, it, expect } from "vitest";
import {
  createTransactionSchema,
  listTransactionQuerySchema,
} from "../../src/validations/transactionValidation.js";
import { transferWalletSchema } from "../../src/validations/walletValidation.js";

const baseTx = {
  walletId: 1,
  type: "expense",
  amount: 50000,
  transactionDate: "2026-12-01",
};

describe("validations", () => {
  it("query hasReceipt=false được hiểu là false (không phải true)", () => {
    const parsed = listTransactionQuerySchema.parse({ hasReceipt: "false" });
    expect(parsed.hasReceipt).toBe(false);
    expect(listTransactionQuerySchema.parse({ hasReceipt: "true" }).hasReceipt).toBe(true);
    expect(listTransactionQuerySchema.parse({}).hasReceipt).toBeUndefined();
  });

  it("allowNegative chuỗi 'false' không bật cho phép âm", () => {
    expect(createTransactionSchema.parse({ ...baseTx, allowNegative: "false" }).allowNegative).toBe(false);
    expect(createTransactionSchema.parse(baseTx).allowNegative).toBe(false);
  });

  it("từ chối số tiền quá lớn hoặc quá 2 chữ số thập phân", () => {
    expect(createTransactionSchema.safeParse({ ...baseTx, amount: 1e16 }).success).toBe(false);
    expect(createTransactionSchema.safeParse({ ...baseTx, amount: 10.123 }).success).toBe(false);
    expect(createTransactionSchema.safeParse({ ...baseTx, amount: 10.12 }).success).toBe(true);
    expect(createTransactionSchema.safeParse({ ...baseTx, amount: "1500" }).data.amount).toBe(1500);
  });

  it("chuyển ví: không cho cùng ví, fee mặc định 0", () => {
    const base = { fromWalletId: 1, toWalletId: 2, amount: 10, transferDate: "2026-12-01" };
    expect(transferWalletSchema.parse(base).fee).toBe(0);
    expect(transferWalletSchema.safeParse({ ...base, toWalletId: 1 }).success).toBe(false);
  });
});
