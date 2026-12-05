import { DataTypes } from "sequelize";

/**
 * Hanh dong ghi du lieu do AI de xuat (tao GD, chuyen tien, nap muc tieu, tra no).
 * AI KHONG BAO GIO tu ghi tien: no chi tao ban ghi "pending", nguoi dung bam
 * Xac nhan thi server moi thuc thi (va kiem tra lai toan bo quyen/so du).
 */
export default (sequelize) => {
  const AiPendingAction = sequelize.define(
    "AiPendingAction",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      sessionId: { type: DataTypes.INTEGER, allowNull: true },
      kind: {
        type: DataTypes.ENUM("create_transaction", "transfer", "goal_contribution", "debt_payment", "create_fixed_expense"),
        allowNull: false,
      },
      payload: { type: DataTypes.JSON, allowNull: false },
      // mo ta de hien thi tren the xac nhan (da resolve ten vi/danh muc)
      preview: { type: DataTypes.JSON, allowNull: false },
      status: {
        type: DataTypes.ENUM("pending", "executed", "cancelled", "failed", "expired"),
        allowNull: false,
        defaultValue: "pending",
      },
      result: { type: DataTypes.JSON, allowNull: true },
      error: { type: DataTypes.STRING(500), allowNull: true },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
      resolvedAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "ai_pending_actions",
      timestamps: true,
      indexes: [{ fields: ["userId", "status"] }, { fields: ["sessionId"] }],
    }
  );
  return AiPendingAction;
};
