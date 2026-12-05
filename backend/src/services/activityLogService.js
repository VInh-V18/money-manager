import { ActivityLog } from "../models/index.js";

/**
 * @param {{ userId: number, action: string, entityType: string, entityId?: number | null,
 *   payload?: unknown, ipAddress?: string | null, transaction?: import("sequelize").Transaction | null }} entry
 */
export const writeActivityLog = async ({
  userId,
  action,
  entityType,
  entityId,
  payload,
  ipAddress,
  transaction,
}) => {
  if (!userId || !action || !entityType) return;
  await ActivityLog.create(
    {
      userId,
      action,
      entityType,
      entityId,
      payload,
      ipAddress,
    },
    transaction ? { transaction } : undefined
  ).catch(() => {});
};
