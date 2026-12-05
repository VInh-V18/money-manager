/**
 * Schema zod cho API chi phi co dinh va goi y khoan lap lai: kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { money, boolish, updateSchemaOf, dateOnly } from "./common.js";

const freqEnum = z.enum(["daily", "weekly", "monthly", "yearly", "custom"]);

export const createFixedExpenseSchema = z.object({  // POST /api/fixed-expenses
  walletId: z.coerce.number().int().positive(),
  categoryId: z.coerce.number().int().positive().optional().nullable(),
  name: z.string().min(1).max(150),
  amount: money(),
  frequency: freqEnum.default("monthly"),
  customIntervalDays: z.coerce.number().int().positive().optional().nullable(),
  dayOfMonth: z.coerce.number().int().min(1).max(31).optional().nullable(),
  dayOfWeek: z.coerce.number().int().min(0).max(6).optional().nullable(),
  startDate: dateOnly(),
  endDate: dateOnly().optional().nullable(),
  autoDeduct: boolish().default(true),
  remindDaysBefore: z.coerce.number().int().min(0).max(30).default(1),
  note: z.string().max(500).optional().nullable(),
});

export const updateFixedExpenseSchema = updateSchemaOf(createFixedExpenseSchema)  // PUT /api/fixed-expenses/:id
  .extend({
    isActive: boolish().optional(),
  });

export const dismissSuggestionSchema = z.object({ key: z.string().min(3).max(191) });  // POST /api/fixed-expenses/suggestions/dismiss

export const acceptSuggestionSchema = z.object({  // POST /api/fixed-expenses/suggestions/accept
  key: z.string().min(3).max(191),
  walletId: z.coerce.number().int().positive().optional(),
  categoryId: z.coerce.number().int().positive().nullable().optional(),
  name: z.string().trim().min(1).max(150).optional(),
  amount: money().optional(),
  autoDeduct: boolish().optional(),
  remindDaysBefore: z.coerce.number().int().min(0).max(30).optional(),
});
