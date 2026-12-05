/**
 * Schema zod cho API giao dich (tao/sua/xoa/loc, thu nhap theo ngay/gio): kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { money, moneyNonNegative, boolish, dateOnly } from "./common.js";

// Loai chi tiet cua giao dich (luong theo ngay/gio, thuong, hoan tien...) - khop cot transactions.subType
const subTypeEnum = z.enum([
  "regular",
  "daily_wage",
  "hourly_wage",
  "bonus",
  "freelance",
  "salary",
  "gift",
  "refund",
  "fixed",
  "transfer_fee",
  "other",
]);

// Khoa chong tao trung do app sinh: gui lai cung khoa thi nhan lai giao dich cu, khong tao them
const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, "Idempotency key quá ngắn")
  .max(100, "Idempotency key quá dài")
  .regex(/^[a-zA-Z0-9:_-]+$/, "Idempotency key không hợp lệ");

export const createTransactionSchema = z.object({  // POST /api/transactions
  walletId: z.coerce.number().int().positive(),
  categoryId: z.coerce.number().int().positive().optional().nullable(),
  type: z.enum(["income", "expense"]),
  subType: subTypeEnum.default("regular"),
  amount: money("Số tiền phải > 0"),
  description: z.string().max(255).optional().nullable(),
  note: z.string().max(1000).optional().nullable(),
  transactionDate: dateOnly("Ngày phải dạng YYYY-MM-DD"),
  transactionTime: z
    .string()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/, "Giờ phải dạng HH:MM hoặc HH:MM:SS")
    .optional()
    .nullable(),
  receiptUrl: z.string().max(1000).optional().nullable(),
  idempotencyKey: idempotencyKeySchema.optional().nullable(),
  // Du lieu phu tu do: tags, so gio lam, ca lam...
  metadata: z.record(z.string(), z.any()).optional().nullable(),
  // chi tieu hot tuc thoi co the bo qua canh bao am tien
  allowNegative: boolish().default(false),
});

export const updateTransactionSchema = z.object({  // PUT /api/transactions/:id
  walletId: z.coerce.number().int().positive().optional(),
  categoryId: z.coerce.number().int().positive().optional().nullable(),
  type: z.enum(["income", "expense"]).optional(),
  subType: subTypeEnum.optional(),
  amount: money().optional(),
  description: z.string().max(255).optional().nullable(),
  note: z.string().max(1000).optional().nullable(),
  transactionDate: dateOnly().optional(),
  transactionTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional().nullable(),
  receiptUrl: z.string().max(1000).optional().nullable(),
  metadata: z.record(z.string(), z.any()).optional().nullable(),
  allowNegative: boolish().default(false),
});

export const deleteTransactionsBulkSchema = z.object({  // DELETE /api/transactions/bulk
  ids: z
    .array(z.coerce.number().int().positive())
    .min(1, "Chọn ít nhất 1 giao dịch")
    .max(100, "Chỉ được xóa tối đa 100 giao dịch mỗi lần"),
});

export const listTransactionQuerySchema = z.object({  // GET /api/transactions (query)
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  type: z.enum(["income", "expense"]).optional(),
  walletId: z.coerce.number().int().positive().optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  // YYYY-MM-DD
  fromDate: dateOnly().optional(),
  toDate: dateOnly().optional(),
  minAmount: moneyNonNegative().optional(),
  maxAmount: moneyNonNegative().optional(),
  search: z.string().max(255).optional(),
  tag: z.string().trim().max(80).optional(),
  hasReceipt: boolish().optional(),
  // dat hang: createdAt | transactionDate | amount
  sortBy: z.enum(["transactionDate", "createdAt", "amount"]).default("transactionDate"),
  sortDir: z.enum(["asc", "desc"]).default("desc"),
  // "cursor": phan trang keyset (khong OFFSET, khong dem lai moi trang) cho danh sach cuon vo han
  paginate: z.enum(["page", "cursor"]).default("page"),
  cursor: z.string().max(500).optional(),
});

// helper rieng cho thu nhap theo ngay/gio
export const createDailyWageSchema = z.object({  // POST /api/transactions/daily-wage
  walletId: z.coerce.number().int().positive(),
  categoryId: z.coerce.number().int().positive().optional().nullable(),
  dailyRate: money(),
  numberOfDays: z.coerce.number().int().positive().max(366, "Tối đa 366 ngày"),
  startDate: dateOnly(),
  description: z.string().max(255).optional().nullable(),
});

export const createHourlyWageSchema = z.object({  // POST /api/transactions/hourly-wage
  walletId: z.coerce.number().int().positive(),
  categoryId: z.coerce.number().int().positive().optional().nullable(),
  hourlyRate: money(),
  numberOfHours: z.coerce.number().positive().max(744, "Tối đa 744 giờ (1 tháng)"),
  workDate: dateOnly(),
  shift: z.string().max(50).optional().nullable(),
  description: z.string().max(255).optional().nullable(),
});
