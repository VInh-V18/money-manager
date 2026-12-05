/** Migration 004: tro ly AI dang agent - them cot metadata (model, tool da dung...) cho ai_chat_messages. */

import { DataTypes } from "sequelize";

// Bang ai_pending_actions moi duoc sequelize.sync() tao tu dong.
// Migration nay chi them cot metadata cho bang ai_chat_messages da ton tai.
export const up = async ({ context: qi }) => {
  let table;
  try {
    table = await qi.describeTable("ai_chat_messages");
  } catch {
    return;
  }
  if (!table.metadata) {
    await qi.addColumn("ai_chat_messages", "metadata", { type: DataTypes.JSON, allowNull: true });
  }
};

export const down = async ({ context: qi }) => {
  await qi.removeColumn("ai_chat_messages", "metadata").catch(() => {});
};
