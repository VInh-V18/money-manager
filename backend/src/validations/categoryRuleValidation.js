/**
 * Schema zod cho API quy tac tu phan loai giao dich: kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { moneyNonNegative } from "./common.js";
import { isValidDateOnly } from "../utils/date.js";

const optionalMoney = moneyNonNegative().nullable().optional();
const id = z.coerce.number().int().positive();
const dateOnly = z.string().refine(isValidDateOnly, "Ngày không hợp lệ (YYYY-MM-DD)");

const ruleBody = {
  categoryId: id,
  pattern: z.string().trim().min(2, "Từ khoá tối thiểu 2 ký tự").max(120),
  matchType: z.enum(["contains", "starts_with", "exact"]).optional(),
  minAmount: optionalMoney,
  maxAmount: optionalMoney,
  walletId: id.nullable().optional(),
  priority: z.coerce.number().int().min(1).max(10000).optional(),
};

export const createCategoryRuleSchema = z.object(ruleBody);  // POST /api/category-rules

export const updateCategoryRuleSchema = z  // PUT /api/category-rules/:id
  .object({
    ...Object.fromEntries(Object.entries(ruleBody).map(([k, v]) => [k, v.optional()])),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Không có gì để cập nhật");

export const listCategoryRulesQuerySchema = z.object({ source: z.enum(["user", "learned"]).optional() });  // GET /api/category-rules (query)

export const testCategoryRuleSchema = z.object({  // POST /api/category-rules/test
  description: z.string().trim().min(1).max(255),
  note: z.string().max(1000).optional(),
  type: z.enum(["income", "expense"]).optional(),
  amount: moneyNonNegative().optional(),
  walletId: id.optional(),
});

export const applyCategoryRulesSchema = z.object({  // POST /api/category-rules/apply
  fromDate: dateOnly.optional(),
  toDate: dateOnly.optional(),
  dryRun: z.boolean().optional(),
});
