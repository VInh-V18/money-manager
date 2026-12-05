import { DataTypes } from "sequelize";

/** Goi y khoan lap lai ma nguoi dung da bam "Bo qua" (khong goi y lai) */
export default (sequelize) =>
  sequelize.define(
    "RecurringDismissal",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      key: { type: DataTypes.STRING(191), allowNull: false },
    },
    {
      tableName: "recurring_dismissals",
      timestamps: true,
      updatedAt: false,
      indexes: [{ unique: true, fields: ["userId", "key"] }],
    }
  );
