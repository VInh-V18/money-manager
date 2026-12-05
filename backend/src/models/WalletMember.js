import { DataTypes } from "sequelize";

/**
 * Thanh vien vi chia se (so chung gia dinh). Chu vi = wallets.userId (khong nam trong bang nay).
 *  - editor: xem + ghi/sua/xoa giao dich trong vi
 *  - viewer: chi xem
 * Giao dich thanh vien ghi van thuoc so cua chu vi (transactions.userId = chu vi,
 * createdByUserId = thanh vien) -> bao cao/ngan sach cua chu vi day du.
 */
export default (sequelize) =>
  sequelize.define(
    "WalletMember",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      walletId: { type: DataTypes.INTEGER, allowNull: false },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      role: { type: DataTypes.ENUM("editor", "viewer"), allowNull: false, defaultValue: "editor" },
      status: { type: DataTypes.ENUM("pending", "active"), allowNull: false, defaultValue: "pending" },
      invitedByUserId: { type: DataTypes.INTEGER, allowNull: false },
      respondedAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "wallet_members",
      timestamps: true,
      indexes: [{ unique: true, fields: ["walletId", "userId"] }, { fields: ["userId", "status"] }],
    }
  );
