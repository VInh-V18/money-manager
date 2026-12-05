/**
 * Schema zod cho API tai san rong (tai san / khoan vay ngoai vi): kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { moneyNonNegative } from "./common.js";
import { ASSET_CATEGORIES, LIABILITY_CATEGORIES } from "../models/NetWorthItem.js";

const category = z.enum([...ASSET_CATEGORIES, ...LIABILITY_CATEGORIES]);
const currency = z.string().trim().length(3).toUpperCase();

export const createNetWorthItemSchema = z.object({  // POST /api/net-worth/items
  kind: z.enum(["asset", "liability"]),
  category: category.optional(),
  name: z.string().trim().min(1, "Nhập tên").max(120),
  value: moneyNonNegative(),
  currency: currency.optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

export const updateNetWorthItemSchema = z  // PUT /api/net-worth/items/:id
  .object({
    category: category.optional(),
    name: z.string().trim().min(1).max(120).optional(),
    value: moneyNonNegative().optional(),
    currency: currency.optional(),
    note: z.string().trim().max(500).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Không có gì để cập nhật");
