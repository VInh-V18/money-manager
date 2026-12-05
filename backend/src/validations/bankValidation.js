/**
 * Schema zod cho API dong bo ngan hang qua SePay/Casso (ket noi, webhook): kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { BANK_PROVIDERS } from "../models/BankConnection.js";
import { BANK_EVENT_STATUSES } from "../models/BankEvent.js";

const id = z.coerce.number().int().positive();
const accountMap = z
  .array(
    z.object({
      accountNumber: z.string().trim().min(4, "Số tài khoản quá ngắn").max(40).regex(/^[0-9A-Za-z.\- ]+$/, "Số tài khoản không hợp lệ"),
      walletId: id,
    })
  )
  .max(20, "Tối đa 20 tài khoản mỗi kết nối");

const settings = {
  name: z.string().trim().min(1).max(80),
  walletId: id.nullable().optional(),
  accountMap: accountMap.optional(),
  autoCategorize: z.boolean().optional(),
  matchManual: z.boolean().optional(),
  notify: z.boolean().optional(),
};

export const createBankConnectionSchema = z  // POST /api/bank-connections
  .object({ provider: z.enum(BANK_PROVIDERS), ...settings })
  .refine((v) => v.walletId || v.accountMap?.length, { message: "Chọn ví nhận giao dịch", path: ["walletId"] });

export const updateBankConnectionSchema = z  // PUT /api/bank-connections/:id
  .object({ ...settings, name: settings.name.optional(), isActive: z.boolean().optional() })
  .refine((v) => Object.keys(v).length > 0, "Không có gì để cập nhật");

export const bankEventsQuerySchema = z.object({  // GET /api/bank-connections/:id/events (query)
  limit: z.coerce.number().int().min(1).max(200).optional(),
  status: z.enum(BANK_EVENT_STATUSES).optional(),
});

/** Payload webhook: kiem tra chi tiet theo tung nha cung cap trong service (giu nguyen ban goc) */
export const bankWebhookBodySchema = z.looseObject({});  // POST /api/bank-webhooks/:provider/:token, POST /api/bank-webhooks/:provider
