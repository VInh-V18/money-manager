/**
 * Schema zod cho API tro ly AI (chat, phan loai, ghi chep bang loi noi, bo nho): kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { dateOnly } from "./common.js";

export const aiChatSchema = z.object({  // POST /api/ai/chat, POST /api/ai/chat/stream
  message: z.string().trim().min(1).max(2000),
  mode: z
    .enum(["advisor", "forecast", "risk", "budget", "transaction_parser"])
    .default("advisor"),
  sessionId: z.coerce.number().int().positive().optional().nullable(),
});

export const aiTextSchema = z.object({  // POST /api/ai/natural-transaction, POST /api/ai/drafts/text
  text: z.string().trim().min(2).max(500),
  type: z.enum(["income", "expense"]).optional(),
});

/** Phan loai: them so tien / vi de ap dung quy tac co dieu kien */
export const aiClassifySchema = aiTextSchema.extend({  // POST /api/ai/classify
  amount: z.coerce.number().min(0).max(1e15).optional(),
  walletId: z.coerce.number().int().positive().optional(),
});

export const aiActionListSchema = z.object({  // GET /api/ai/actions (query)
  status: z.enum(["pending", "executed", "cancelled", "failed", "expired"]).optional(),
  sessionId: z.coerce.number().int().positive().optional(),
});

export const aiSpendingTotalSchema = z  // GET /api/ai/spending-total (query)
  .object({
    fromDate: dateOnly().optional(),
    toDate: dateOnly().optional(),
  })
  .refine((d) => !d.fromDate || !d.toDate || d.fromDate <= d.toDate, {
    message: "fromDate phải trước hoặc bằng toDate",
    path: ["toDate"],
  });

export const aiMemorySchema = z.object({  // POST /api/ai/memories
  content: z.string().trim().min(3).max(300),
  category: z.enum(["preference", "goal", "fact"]).default("fact"),
});
