/**
 * Schema zod cho API khu quan tri (doi vai tro, xu ly gop y): kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";

export const updateUserRoleSchema = z.object({  // PUT /api/admin/users/:id/role
  role: z.enum(["USER", "ADMIN", "SUPER_ADMIN", "PREMIUM_USER", "SUPPORT", "AUDITOR"]),
});

export const updateFeedbackStatusSchema = z.object({  // PUT /api/admin/feedback/:id/status
  status: z.enum(["open", "reviewing", "resolved", "closed"]),
});
