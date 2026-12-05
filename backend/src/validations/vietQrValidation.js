/**
 * Schema zod cho API VietQR (tai khoan nhan tien, ma QR, chia tien nhom): kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { dateOnly, money } from "./common.js";

const id = z.coerce.number().int().positive();

export const createBankAccountSchema = z.object({  // POST /api/bank-accounts
  bankBin: z.string().regex(/^\d{6}$/, "Mã ngân hàng (BIN) gồm 6 chữ số"),
  accountNumber: z
    .string()
    .transform((v) => v.replace(/\s+/g, ""))
    .pipe(z.string().regex(/^[0-9A-Za-z]{4,19}$/, "Số tài khoản 4–19 ký tự chữ/số")),
  accountName: z.string().trim().max(100).nullable().optional(),
  isDefault: z.boolean().optional(),
});

export const updateBankAccountSchema = z  // PUT /api/bank-accounts/:id
  .object({ accountName: z.string().trim().max(100).nullable().optional(), isDefault: z.boolean().optional() })
  .refine((v) => Object.keys(v).length > 0, "Không có gì để cập nhật");

export const receiveQrSchema = z.object({  // POST /api/bank-accounts/qr
  accountId: id.optional(),
  amount: money().optional(),
  message: z.string().trim().max(100).optional(),
});

export const debtQrQuerySchema = z.object({ accountId: id.optional() });  // GET /api/debts/:id/qr (query)

export const createBillSplitSchema = z  // POST /api/bill-splits
  .object({
    title: z.string().trim().min(1, "Nhập tên hoá đơn").max(120),
    totalAmount: money(),
    walletId: id,
    categoryId: id.nullable().optional(),
    splitDate: dateOnly(),
    dueDate: dateOnly().nullable().optional(),
    mode: z.enum(["equal", "custom"]).default("equal"),
    includeMe: z.boolean().default(true),
    myShare: z.coerce.number().min(0).nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
    allowNegative: z.boolean().optional(),
    participants: z
      .array(
        z.object({
          name: z.string().trim().min(1, "Nhập tên").max(150),
          phone: z.string().trim().max(20).nullable().optional(),
          amount: z.coerce.number().min(0).nullable().optional(),
        })
      )
      .min(1, "Thêm ít nhất một người")
      .max(30, "Tối đa 30 người"),
  })
  .refine((v) => !v.dueDate || v.dueDate >= v.splitDate, { message: "Hạn trả phải sau ngày chia", path: ["dueDate"] });

export const listBillSplitsQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).optional() });  // GET /api/bill-splits (query)
