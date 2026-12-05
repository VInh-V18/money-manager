/**
 * Bang notification_preferences: cai dat thong bao cua tung nguoi (1 dong / nguoi): kenh nhan, loai thong bao,
 * nhac ghi chep hang ngay, bao cao email dinh ky.
 */

import { DataTypes } from "sequelize";

// Moi loai thong bao app co the gui (cot notifications.type cung dung danh sach nay)
export const NOTIFICATION_TYPES = [
  "budget_warning",
  "budget_exceeded",
  "low_balance",
  "fixed_expense_due",
  "fixed_expense_generated",
  "abnormal_spending",
  "goal_progress",
  "debt_due",
  "remind_log",
  "system",
  "bank_transaction",
];

/** Bao cao tai chinh dinh ky qua email (AI viet nhan xet) */
export const REPORT_EMAIL_FREQUENCIES = ["off", "weekly", "monthly", "both"];

// Mac dinh bat moi loai: { budget_warning: true, ... }
export const defaultTypePreferences = () =>
  NOTIFICATION_TYPES.reduce((acc, type) => {
    acc[type] = true;
    return acc;
  }, {});

export default (sequelize) => {
  const NotificationPreference = sequelize.define(
    "NotificationPreference",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
      inAppEnabled: { type: DataTypes.BOOLEAN, defaultValue: true },  // luu thong bao vao chuong trong app
      // thong bao day toi trinh duyet / app dien thoai da dang ky
      pushEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      emailEnabled: { type: DataTypes.BOOLEAN, defaultValue: false },  // gui them email cho thong bao quan trong
      remindLogEnabled: { type: DataTypes.BOOLEAN, defaultValue: true },  // nhac "hom nay chua ghi chep" neu ca ngay chua co giao dich
      remindLogTime: { type: DataTypes.STRING(5), allowNull: false, defaultValue: "20:00" },  // gio nhac (HH:mm)
      lastRemindLogDate: { type: DataTypes.DATEONLY, allowNull: true },
      // Bat/tat tung loai: { budget_warning: true, low_balance: false, ... }
      typePreferences: {
        type: DataTypes.JSON,
        allowNull: false,
        defaultValue: defaultTypePreferences(),
      },
      reportEmailFrequency: {
        type: DataTypes.ENUM(...REPORT_EMAIL_FREQUENCIES),
        allowNull: false,
        defaultValue: "off",
      },
      // ngay CUOI cua ky da gui bao cao (chong gui lai khi job chay lai)
      lastWeeklyReportAt: { type: DataTypes.DATEONLY, allowNull: true },
      lastMonthlyReportAt: { type: DataTypes.DATEONLY, allowNull: true },
    },
    {
      tableName: "notification_preferences",
      timestamps: true,
      indexes: [{ unique: true, fields: ["userId"] }],
    }
  );

  return NotificationPreference;
};
