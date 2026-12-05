import { z } from "zod";

export const scheduleDeletionSchema = z.object({
  password: z.string().min(1).max(200).optional(),
  confirm: z.string().trim().min(1, 'Gõ "XOA" để xác nhận').max(10),
});
