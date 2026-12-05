import { DataTypes } from "sequelize";

/**
 * Bo nho dai han cua tro ly AI: dieu nguoi dung muon AI nho (muc tieu, thoi quen,
 * so thich trinh bay...). Dua vao system prompt moi phien; nguoi dung xem/xoa trong Cai dat.
 */
export default (sequelize) =>
  sequelize.define(
    "AiMemory",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      content: { type: DataTypes.STRING(300), allowNull: false },
      category: { type: DataTypes.ENUM("preference", "goal", "fact"), allowNull: false, defaultValue: "fact" },
      source: { type: DataTypes.ENUM("user", "agent"), allowNull: false, defaultValue: "agent" },
    },
    {
      tableName: "ai_memories",
      timestamps: true,
      indexes: [{ fields: ["userId", "updatedAt"] }],
    }
  );
