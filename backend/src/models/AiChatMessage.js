/** Bang ai_chat_messages: tung tin nhan trong 1 phien chat voi tro ly AI (nguoi dung hoi / AI tra loi). */

import { DataTypes } from "sequelize";

export default (sequelize) => {
  const AiChatMessage = sequelize.define(
    "AiChatMessage",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      sessionId: { type: DataTypes.INTEGER, allowNull: false },
      role: {
        type: DataTypes.ENUM("user", "assistant"),
        allowNull: false,
      },
      content: { type: DataTypes.TEXT("long"), allowNull: false },
      // { model, usage, toolsUsed: [...], actionIds: [...], mode }
      metadata: { type: DataTypes.JSON, allowNull: true },
    },
    {
      tableName: "ai_chat_messages",
      timestamps: true,
      updatedAt: false,
      // dem tin nhan nguoi dung trong ngay (gioi han luot hoi AI)
      indexes: [{ fields: ["sessionId"] }, { name: "idx_ai_messages_session_role_created", fields: ["sessionId", "role", "createdAt"] }],
    }
  );

  return AiChatMessage;
};
