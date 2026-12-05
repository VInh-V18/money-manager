/** Bang ai_chat_sessions: 1 cuoc tro chuyen voi tro ly AI (danh sach o cot trai trang AI). */

import { DataTypes } from "sequelize";

export default (sequelize) => {
  const AiChatSession = sequelize.define(
    "AiChatSession",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      title: { type: DataTypes.STRING(255), allowNull: true },
      // tom tat phan dau cuoc tro chuyen dai (de gui LLM it token ma van nho boi canh)
      summary: { type: DataTypes.TEXT, allowNull: true },
      summarizedUntilId: { type: DataTypes.INTEGER, allowNull: true },  // id tin nhan cuoi da gop vao summary
    },
    {
      tableName: "ai_chat_sessions",
      timestamps: true,
      indexes: [
        { fields: ["userId"] },
        { fields: ["userId", "createdAt"] },
      ],
    }
  );

  return AiChatSession;
};
