import { DataTypes } from "sequelize";

/**
 * Tai san / khoan vay NGOAI vi tien: nha, xe, co phieu, vang, so tiet kiem, vay mua nha...
 * Gia tri cap nhat tay (valueUpdatedAt de nhac cap nhat dinh ky).
 */
export const ASSET_CATEGORIES = ["real_estate", "vehicle", "investment", "gold", "savings", "other_asset"];
export const LIABILITY_CATEGORIES = ["mortgage", "loan", "credit_card", "other_liability"];

export default (sequelize) =>
  sequelize.define(
    "NetWorthItem",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      kind: { type: DataTypes.ENUM("asset", "liability"), allowNull: false },
      category: { type: DataTypes.ENUM(...ASSET_CATEGORIES, ...LIABILITY_CATEGORIES), allowNull: false },
      name: { type: DataTypes.STRING(120), allowNull: false },
      currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: "VND" },
      value: { type: DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
      note: { type: DataTypes.STRING(500), allowNull: true },
      isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      valueUpdatedAt: { type: DataTypes.DATE, allowNull: true },
    },
    { tableName: "net_worth_items", timestamps: true, indexes: [{ fields: ["userId", "kind"] }] }
  );
