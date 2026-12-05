import { z } from "zod";

export const updateTelegramSchema = z.object({ notify: z.boolean() });

/** Update cua Telegram: chi can update_id; phan con lai xu ly than trong trong service */
export const telegramUpdateSchema = z.looseObject({ update_id: z.number().int() });
