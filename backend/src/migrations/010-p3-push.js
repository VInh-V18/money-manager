import { DataTypes } from "sequelize";

/** P3 thong bao day: bat/tat theo nguoi dung. Bang push_subscriptions moi do sync() tao. */
export const up = async ({ context: qi }) => {
  const desc = await qi.describeTable("notification_preferences").catch(() => null);
  if (desc && !desc.pushEnabled) {
    await qi.addColumn("notification_preferences", "pushEnabled", { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true });
  }
};

export const down = async ({ context: qi }) => {
  await qi.removeColumn("notification_preferences", "pushEnabled").catch(() => {});
};
