import { DataTypes } from "sequelize";
import { NOTIFICATION_TYPES } from "../models/NotificationPreference.js";

/** P4: loai thong bao moi (bien dong so du ngan hang...). Bang bank_* moi do sync() tao. */
export const up = async ({ context: qi }) => {
  const desc = await qi.describeTable("notifications").catch(() => null);
  if (!desc) return;
  await qi.changeColumn("notifications", "type", { type: DataTypes.ENUM(...NOTIFICATION_TYPES), allowNull: false });
};

export const down = async () => {};
