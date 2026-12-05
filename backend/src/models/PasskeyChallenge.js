import { DataTypes } from "sequelize";

/** Challenge WebAuthn dung 1 lan, song 5 phut (chong phat lai) */
export default (sequelize) =>
  sequelize.define(
    "PasskeyChallenge",
    {
      id: { type: DataTypes.UUID, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: true },
      purpose: { type: DataTypes.ENUM("register", "login"), allowNull: false },
      challenge: { type: DataTypes.STRING(255), allowNull: false },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
    },
    { tableName: "passkey_challenges", timestamps: true, updatedAt: false, indexes: [{ fields: ["expiresAt"] }] }
  );
