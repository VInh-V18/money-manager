/**
 * Schema zod cho API vi (tao/sua, chuyen tien, doi soat, thanh vien vi chung): kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { money, moneyNonNegative, boolish, dateOnly } from "./common.js";
import { MAX_AMOUNT } from "../utils/money.js";
import { currencyCode } from "./currencyValidation.js";

// Cac loai vi tao duoc qua API
const walletTypeEnum = z.enum([
  "cash",
  "bank",
  "ewallet",
  "saving",
  "investment",
  "other",
]);

export const createWalletSchema = z.object({  // POST /api/wallets
  name: z.string().min(1, "Vui lòng nhập tên ví").max(100),
  type: walletTypeEnum.default("cash"),
  initialBalance: moneyNonNegative("Số dư không được âm").default(0),
  currency: currencyCode().default("VND"),
  color: z.string().max(20).default("#3B82F6"),
  icon: z.string().max(50).default("wallet"),
  note: z.string().max(500).optional().nullable(),
  lowBalanceThreshold: moneyNonNegative().optional().nullable(),
  excludeFromTotal: boolish().default(false),
});

export const updateWalletSchema = z.object({  // PUT /api/wallets/:id
  name: z.string().min(1).max(100).optional(),
  type: walletTypeEnum.optional(),
  currency: currencyCode().optional(),
  color: z.string().max(20).optional(),
  icon: z.string().max(50).optional(),
  note: z.string().max(500).optional().nullable(),
  lowBalanceThreshold: moneyNonNegative().optional().nullable(),
  isActive: boolish().optional(),
  excludeFromTotal: boolish().optional(),
});

export const transferWalletSchema = z  // POST /api/wallets/transfer
  .object({
    fromWalletId: z.coerce.number().int().positive(),
    toWalletId: z.coerce.number().int().positive(),
    amount: money("Số tiền phải > 0"),
    fee: moneyNonNegative().default(0),
    // vi dich khac loai tien: so tien nhan duoc (theo tien vi dich); bo trong -> quy doi theo ty gia
    toAmount: money("Số tiền nhận phải > 0").optional().nullable(),
    transferDate: dateOnly("Ngày phải dạng YYYY-MM-DD"),
    note: z.string().max(500).optional().nullable(),
  })
  .refine((d) => d.fromWalletId !== d.toWalletId, {
    message: "Ví nguồn và ví đích phải khác nhau",
    path: ["toWalletId"],
  });

/** Doi soat: so du thuc te co the am (the tin dung, vi no) */
export const reconcileWalletSchema = z.object({  // POST /api/wallets/:id/reconcile
  actualBalance: z.coerce
    .number()
    .min(-MAX_AMOUNT, "Số dư quá lớn")
    .max(MAX_AMOUNT, "Số dư quá lớn")
    .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Tối đa 2 chữ số thập phân"),
  mode: z.enum(["adjust", "transaction"]).default("adjust"),
  categoryId: z.coerce.number().int().positive().nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  date: dateOnly().optional(),
});

export const inviteMemberSchema = z.object({  // POST /api/wallets/:id/members
  email: z.string().trim().toLowerCase().email("Email không hợp lệ").max(255),
  role: z.enum(["editor", "viewer"]).default("editor"),
});

export const memberRoleSchema = z.object({ role: z.enum(["editor", "viewer"]) });  // PATCH /api/wallets/:id/members/:memberId
