import { DataTypes } from "sequelize";

/**
 * Thiet bi nhan thong bao day: trinh duyet / PWA (Web Push, VAPID) hoac app Android/iOS (FCM).
 * endpoint: URL push (webpush) hoac token FCM; endpointHash de dam bao duy nhat (endpoint dai).
 */
export default (sequelize) =>
  sequelize.define(
    "PushSubscription",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      kind: { type: DataTypes.ENUM("webpush", "fcm"), allowNull: false },
      endpoint: { type: DataTypes.TEXT, allowNull: false },
      endpointHash: { type: DataTypes.STRING(64), allowNull: false, unique: "uniq_push_endpoint" },
      // webpush: { p256dh, auth }
      keys: { type: DataTypes.JSON, allowNull: true },
      platform: { type: DataTypes.STRING(20), allowNull: true },
      userAgent: { type: DataTypes.STRING(300), allowNull: true },
      lastSuccessAt: { type: DataTypes.DATE, allowNull: true },
      failureCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    { tableName: "push_subscriptions", timestamps: true, indexes: [{ fields: ["userId"] }] }
  );
