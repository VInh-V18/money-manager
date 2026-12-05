/**
 * Schema zod cho API cai dat thong bao: kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { boolish } from "./common.js";
import { NOTIFICATION_TYPES, REPORT_EMAIL_FREQUENCIES } from "../models/NotificationPreference.js";

const notificationTypePreferenceSchema = z
  .object(
    NOTIFICATION_TYPES.reduce((shape, type) => {
      shape[type] = boolish().optional();
      return shape;
    }, {})
  )
  .partial();

export const updateNotificationPreferenceSchema = z.object({  // PUT /api/notifications/preferences
  inAppEnabled: boolish().optional(),
  emailEnabled: boolish().optional(),
  pushEnabled: boolish().optional(),
  remindLogEnabled: boolish().optional(),
  remindLogTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, "Gio nhac phai dang HH:MM")
    .optional(),
  typePreferences: notificationTypePreferenceSchema.optional(),
  reportEmailFrequency: z.enum(REPORT_EMAIL_FREQUENCIES).optional(),
});
