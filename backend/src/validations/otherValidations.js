/**
 * Schema zod cho API muc tieu tiet kiem, khoan no, mau chi nhanh: kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { money, moneyNonNegative, boolish, updateSchemaOf, dateOnly } from "./common.js";

// ===== FinancialGoal =====
export const createGoalSchema = z.object({  // POST /api/goals
  walletId: z.coerce.number().int().positive().optional().nullable(),
  name: z.string().min(1).max(150),
  targetAmount: money(),
  currentAmount: moneyNonNegative().default(0),
  targetDate: dateOnly().optional().nullable(),
  startDate: dateOnly(),
  icon: z.string().max(50).default("target"),
  color: z.string().max(20).default("#A855F7"),
  note: z.string().max(500).optional().nullable(),
});

export const updateGoalSchema = updateSchemaOf(createGoalSchema).extend({  // PUT /api/goals/:id
  status: z.enum(["active", "completed", "cancelled"]).optional(),
});

export const addToGoalSchema = z.object({  // POST /api/goals/:id/add
  amount: money(),
});

export const withdrawFromGoalSchema = z.object({  // POST /api/goals/:id/withdraw
  amount: money(),
});

// ===== Debt =====
export const createDebtSchema = z.object({  // POST /api/debts
  walletId: z.coerce.number().int().positive().optional().nullable(),
  type: z.enum(["owed_by_me", "owed_to_me"]),
  personName: z.string().min(1).max(150),
  personPhone: z.string().max(20).optional().nullable(),
  amount: money(),
  paidAmount: moneyNonNegative().default(0),
  borrowedDate: dateOnly(),
  dueDate: dateOnly().optional().nullable(),
  note: z.string().max(500).optional().nullable(),
});

export const updateDebtSchema = updateSchemaOf(createDebtSchema);  // PUT /api/debts/:id

export const payDebtSchema = z.object({  // POST /api/debts/:id/pay
  amount: money(),
  // co tao giao dich tuong ung trong vi khong
  walletId: z.coerce.number().int().positive().optional().nullable(),
  payDate: dateOnly(),
  note: z.string().max(500).optional().nullable(),
});

// ===== ExpenseTemplate =====
export const createTemplateSchema = z.object({  // POST /api/templates
  walletId: z.coerce.number().int().positive().optional().nullable(),
  categoryId: z.coerce.number().int().positive().optional().nullable(),
  name: z.string().min(1).max(100),
  defaultAmount: moneyNonNegative().optional().nullable(),
  type: z.enum(["income", "expense"]).default("expense"),
  icon: z.string().max(50).default("zap"),
  color: z.string().max(20).default("#F59E0B"),
  defaultNote: z.string().max(255).optional().nullable(),
  isPinned: boolish().default(false),
  sortOrder: z.coerce.number().int().default(0),
});

export const updateTemplateSchema = updateSchemaOf(createTemplateSchema);  // PUT /api/templates/:id

export const useTemplateSchema = z.object({  // POST /api/templates/:id/use
  // cho phep override 1 vai field khi tao tu mau
  amount: money().optional(),
  walletId: z.coerce.number().int().positive().optional(),
  description: z.string().max(255).optional(),
  transactionDate: dateOnly().optional(),
});
