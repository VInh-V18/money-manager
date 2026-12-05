/**
 * Schema zod cho API nhap sao ke ngan hang (xem truoc, ghi): kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { boolish, dateOnly, money } from "./common.js";

export const statementPreviewSchema = z.object({  // POST /api/imports/statement/preview
  walletId: z.coerce.number().int().positive(),
  useAi: boolish().optional().default(false),
});

export const statementCommitSchema = z.object({  // POST /api/imports/statement/commit
  walletId: z.coerce.number().int().positive(),
  bank: z.string().trim().max(20).optional().nullable(),
  rows: z
    .array(
      z.object({
        line: z.coerce.number().int().positive().optional().nullable(),
        date: dateOnly(),
        type: z.enum(["income", "expense"]),
        amount: money(),
        description: z.string().trim().max(255).optional().nullable(),
        reference: z.string().trim().max(100).optional().nullable(),
        categoryId: z.coerce.number().int().positive().optional().nullable(),
        note: z.string().trim().max(1000).optional().nullable(),
        // nguoi dung tu chon danh muc o buoc xem truoc -> hoc "mo ta -> danh muc"
        learn: z.boolean().optional(),
      })
    )
    .min(1, "Chưa chọn giao dịch nào")
    .max(2000, "Tối đa 2000 giao dịch mỗi lần nhập"),
});
