/**
 * Bang notifications: thong bao trong app (chuong). Tao qua notificationService.createNotification, kem day
 * qua socket / Web Push / email tuy cai dat cua nguoi dung.
 */

import { DataTypes } from "sequelize";
import { NOTIFICATION_TYPES } from "./NotificationPreference.js";

export default (sequelize) => {
  const Notification = sequelize.define(
    "Notification",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },

      type: {
        // mot nguon duy nhat cho danh sach loai (them loai -> migration changeColumn)
        type: DataTypes.ENUM(...NOTIFICATION_TYPES),
        allowNull: false,
      },
      title: { type: DataTypes.STRING(255), allowNull: false },
      message: { type: DataTypes.TEXT, allowNull: false },
      // muc do: info | warning | danger | success
      severity: {
        type: DataTypes.ENUM("info", "warning", "danger", "success"),
        defaultValue: "info",
      },
      // de deeplink ve trang nao: vd { entityType: 'budget', entityId: 12 }
      relatedEntity: { type: DataTypes.JSON, allowNull: true },
      isRead: { type: DataTypes.BOOLEAN, defaultValue: false },
      readAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "notifications",
      timestamps: true,
      indexes: [
        { fields: ["userId"] },
        { fields: ["userId", "isRead"] },
        { fields: ["userId", "isRead", "createdAt"] },
        { fields: ["userId", "createdAt"] },
        { fields: ["createdAt"] },
      ],
    }
  );

  return Notification;
};
