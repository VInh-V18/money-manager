import { DataTypes } from "sequelize";

/** P4 quyen rieng tu: hen xoa tai khoan sau 7 ngay (huy duoc trong thoi gian cho) */
export const up = async ({ context: qi }) => {
  const desc = await qi.describeTable("users").catch(() => null);
  if (desc && !desc.deletionScheduledAt) {
    await qi.addColumn("users", "deletionScheduledAt", { type: DataTypes.DATE, allowNull: true });
  }
};

export const down = async ({ context: qi }) => {
  await qi.removeColumn("users", "deletionScheduledAt").catch(() => {});
};
