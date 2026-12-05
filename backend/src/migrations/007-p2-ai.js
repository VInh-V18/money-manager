import { DataTypes } from "sequelize";

/** P2 AI: tom tat phien chat dai + tuy chon bao cao email dinh ky */
const ensureColumn = async (qi, table, column, spec) => {
  let desc;
  try {
    desc = await qi.describeTable(table);
  } catch {
    return;
  }
  if (!desc[column]) await qi.addColumn(table, column, spec);
};

export const up = async ({ context: qi }) => {
  await ensureColumn(qi, "ai_chat_sessions", "summary", { type: DataTypes.TEXT, allowNull: true });
  await ensureColumn(qi, "ai_chat_sessions", "summarizedUntilId", { type: DataTypes.INTEGER, allowNull: true });
  await ensureColumn(qi, "notification_preferences", "reportEmailFrequency", {
    type: DataTypes.ENUM("off", "weekly", "monthly", "both"),
    allowNull: false,
    defaultValue: "off",
  });
  await ensureColumn(qi, "notification_preferences", "lastWeeklyReportAt", { type: DataTypes.DATEONLY, allowNull: true });
  await ensureColumn(qi, "notification_preferences", "lastMonthlyReportAt", { type: DataTypes.DATEONLY, allowNull: true });
};

export const down = async ({ context: qi }) => {
  for (const [table, column] of [
    ["ai_chat_sessions", "summary"],
    ["ai_chat_sessions", "summarizedUntilId"],
    ["notification_preferences", "reportEmailFrequency"],
    ["notification_preferences", "lastWeeklyReportAt"],
    ["notification_preferences", "lastMonthlyReportAt"],
  ]) {
    await qi.removeColumn(table, column).catch(() => {});
  }
};
