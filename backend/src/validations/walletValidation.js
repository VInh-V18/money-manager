import { z } from "zod";
import { money, moneyNonNegative, boolish, dateOnly } from "./common.js";

const walletTypeEnum = z.enum([
  "cash",
  "bank",
  "ewallet",
  "saving",
  "investment",
  "other",
]);

export const createWalletSchema = z.object({
  name: z.string().min(1, "Vui lòng nhập tên ví").max(100),
  type: walletTypeEnum.default("cash"),
  initialBalance: moneyNonNegative("Số dư không được âm").default(0),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Mã tiền tệ phải gồm 3 chữ cái (VND, USD...)").default("VND"),
  color: z.string().max(20).default("#3B82F6"),
  icon: z.string().max(50).default("wallet"),
  note: z.string().max(500).optional().nullable(),
  lowBalanceThreshold: moneyNonNegative().optional().nullable(),
  excludeFromTotal: boolish().default(false),
});

export const updateWalletSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  type: walletTypeEnum.optional(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Mã tiền tệ phải gồm 3 chữ cái (VND, USD...)").optional(),
  color: z.string().max(20).optional(),
  icon: z.string().max(50).optional(),
  note: z.string().max(500).optional().nullable(),
  lowBalanceThreshold: moneyNonNegative().optional().nullable(),
  isActive: boolish().optional(),
  excludeFromTotal: boolish().optional(),
});

export const transferWalletSchema = z
  .object({
    fromWalletId: z.coerce.number().int().positive(),
    toWalletId: z.coerce.number().int().positive(),
    amount: money("Số tiền phải > 0"),
    fee: moneyNonNegative().default(0),
    transferDate: dateOnly("Ngày phải dạng YYYY-MM-DD"),
    note: z.string().max(500).optional().nullable(),
  })
  .refine((d) => d.fromWalletId !== d.toWalletId, {
    message: "Ví nguồn và ví đích phải khác nhau",
    path: ["toWalletId"],
  });
