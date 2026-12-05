/**
 * Schema zod cho API ngan sach: kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { money, boolish, updateSchemaOf, dateOnly } from "./common.js";

const periodEnum = z.enum(["daily", "weekly", "monthly", "yearly", "custom"]);

export const createBudgetSchema = z.object({  // POST /api/budgets
  name: z.string().min(1).max(150),
  categoryId: z.coerce.number().int().positive().optional().nullable(),
  amount: money(),
  period: periodEnum.default("monthly"),
  startDate: dateOnly(),
  endDate: dateOnly().optional().nullable(),
  warnThreshold: z.coerce.number().int().min(1).max(100).default(80),
  strictMode: boolish().default(false),
  note: z.string().max(500).optional().nullable(),
});

export const updateBudgetSchema = updateSchemaOf(createBudgetSchema);  // PUT /api/budgets/:id
