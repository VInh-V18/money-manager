/**
 * Schema zod cho API danh muc thu/chi: kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { moneyNonNegative } from "./common.js";

export const createCategorySchema = z.object({  // POST /api/categories
  name: z.string().min(1, "Vui lòng nhập tên danh mục").max(100),
  type: z.enum(["income", "expense"]),
  icon: z.string().max(50).default("folder"),
  color: z.string().max(20).default("#6B7280"),
  parentId: z.coerce.number().int().positive().optional().nullable(),
  monthlyBudget: moneyNonNegative().optional().nullable(),
  note: z.string().max(500).optional().nullable(),
  sortOrder: z.coerce.number().int().default(0),
});

export const updateCategorySchema = z.object({  // PUT /api/categories/:id
  name: z.string().min(1).max(100).optional(),
  // khong cho doi type vi se gay loan giao dich da co
  icon: z.string().max(50).optional(),
  color: z.string().max(20).optional(),
  parentId: z.coerce.number().int().positive().optional().nullable(),
  monthlyBudget: moneyNonNegative().optional().nullable(),
  note: z.string().max(500).optional().nullable(),
  sortOrder: z.coerce.number().int().optional(),
});
