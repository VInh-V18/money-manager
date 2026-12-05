import { z } from "zod";
import { dateOnly } from "./common.js";

export const aiChatSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  mode: z
    .enum(["advisor", "forecast", "risk", "budget", "transaction_parser"])
    .default("advisor"),
  sessionId: z.coerce.number().int().positive().optional().nullable(),
});

export const aiTextSchema = z.object({
  text: z.string().trim().min(2).max(500),
  type: z.enum(["income", "expense"]).optional(),
});

/** Phan loai: them so tien / vi de ap dung quy tac co dieu kien */
export const aiClassifySchema = aiTextSchema.extend({
  amount: z.coerce.number().min(0).max(1e15).optional(),
  walletId: z.coerce.number().int().positive().optional(),
});

export const aiActionListSchema = z.object({
  status: z.enum(["pending", "executed", "cancelled", "failed", "expired"]).optional(),
  sessionId: z.coerce.number().int().positive().optional(),
});

export const aiSpendingTotalSchema = z
  .object({
    fromDate: dateOnly().optional(),
    toDate: dateOnly().optional(),
  })
  .refine((d) => !d.fromDate || !d.toDate || d.fromDate <= d.toDate, {
    message: "fromDate phải trước hoặc bằng toDate",
    path: ["toDate"],
  });

export const aiMemorySchema = z.object({
  content: z.string().trim().min(3).max(300),
  category: z.enum(["preference", "goal", "fact"]).default("fact"),
});
