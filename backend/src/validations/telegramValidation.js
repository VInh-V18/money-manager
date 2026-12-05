/**
 * Schema zod cho API bot Telegram: kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";

export const updateTelegramSchema = z.object({ notify: z.boolean() });  // PUT /api/telegram

/** Update cua Telegram: chi can update_id; phan con lai xu ly than trong trong service */
export const telegramUpdateSchema = z.looseObject({ update_id: z.number().int() });  // POST /api/telegram/webhook (Telegram goi)
