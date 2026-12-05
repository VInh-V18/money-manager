import { DataTypes } from "sequelize";

/**
 * Quy tac tu phan loai giao dich: "mo ta chua 'grab' -> Di chuyen".
 * source "user": nguoi dung tu dat (uu tien); "learned": hoc tu lan nguoi dung chon danh muc.
 * pattern luu dang da chuan hoa (chu thuong, bo dau, bo so) de so khop nhanh, khong dung regex
 * (tranh ReDoS tu bieu thuc nguoi dung nhap).
 */
export default (sequelize) =>
  sequelize.define(
    "CategoryRule",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      categoryId: { type: DataTypes.INTEGER, allowNull: false },
      type: { type: DataTypes.ENUM("income", "expense"), allowNull: false },
      matchType: { type: DataTypes.ENUM("contains", "starts_with", "exact"), allowNull: false, defaultValue: "contains" },
      pattern: { type: DataTypes.STRING(120), allowNull: false },
      // nguyen van nguoi dung go (hien thi)
      label: { type: DataTypes.STRING(120), allowNull: true },
      minAmount: { type: DataTypes.DECIMAL(18, 2), allowNull: true },
      maxAmount: { type: DataTypes.DECIMAL(18, 2), allowNull: true },
      walletId: { type: DataTypes.INTEGER, allowNull: true },
      priority: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 100 },
      source: { type: DataTypes.ENUM("user", "learned"), allowNull: false, defaultValue: "user" },
      isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      hitCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      lastHitAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "category_rules",
      timestamps: true,
      indexes: [{ fields: ["userId", "type"] }, { name: "idx_category_rules_learned", fields: ["userId", "source", "pattern"] }],
    }
  );
