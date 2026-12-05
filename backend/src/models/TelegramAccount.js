import { DataTypes } from "sequelize";

/**
 * Lien ket tai khoan <-> chat Telegram (1-1). Lien ket bang ma dung 1 lan (chi luu hash, het han 10 phut)
 * qua deep link t.me/<bot>?start=<ma>. chatId null = chua / da huy lien ket.
 */
export default (sequelize) =>
  sequelize.define(
    "TelegramAccount",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
      chatId: { type: DataTypes.BIGINT, allowNull: true, unique: true },
      username: { type: DataTypes.STRING(64), allowNull: true },
      firstName: { type: DataTypes.STRING(64), allowNull: true },
      linkCodeHash: { type: DataTypes.STRING(64), allowNull: true },
      linkCodeExpiresAt: { type: DataTypes.DATE, allowNull: true },
      linkedAt: { type: DataTypes.DATE, allowNull: true },
      notify: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      lastMessageAt: { type: DataTypes.DATE, allowNull: true },
    },
    { tableName: "telegram_accounts", timestamps: true, indexes: [{ fields: ["linkCodeHash"] }] }
  );
