/**
 * Schema zod cho API quyen rieng tu tai khoan (hen xoa tai khoan): kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";

export const scheduleDeletionSchema = z.object({  // POST /api/account/deletion
  password: z.string().min(1).max(200).optional(),
  confirm: z.string().trim().min(1, 'Gõ "XOA" để xác nhận').max(10),
});
