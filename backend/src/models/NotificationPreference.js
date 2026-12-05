import { DataTypes } from "sequelize";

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
      inAppEnabled: { type: DataTypes.BOOLEAN, defaultValue: true },
      // thong bao day toi trinh duyet / app dien thoai da dang ky
      pushEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      emailEnabled: { type: DataTypes.BOOLEAN, defaultValue: false },
      remindLogEnabled: { type: DataTypes.BOOLEAN, defaultValue: true },
      remindLogTime: { type: DataTypes.STRING(5), allowNull: false, defaultValue: "20:00" },
      lastRemindLogDate: { type: DataTypes.DATEONLY, allowNull: true },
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
