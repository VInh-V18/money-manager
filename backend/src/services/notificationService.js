/**
 * Tao va phat thong bao cho nguoi dung theo cai dat cua ho: luu vao chuong trong app + day realtime qua socket,
 * thong bao day (Web Push / FCM), Telegram, email. Moi kenh ngoai deu chay SAU khi transaction commit.
 */

import {
  Notification,
  NotificationPreference,
  User,
} from "../models/index.js";
import {
  NOTIFICATION_TYPES,
  REPORT_EMAIL_FREQUENCIES,
  defaultTypePreferences,
} from "../models/NotificationPreference.js";
import { sendNotificationEmail } from "./mailService.js";
import { sendPushToUser } from "./pushService.js";
import { notifyTelegram } from "./telegram/telegramNotify.js";
import { emitToUser } from "../utils/socket.js";
import { runAfterCommit } from "../utils/dbTransaction.js";
import { logger } from "../utils/logger.js";

/** Chuan hoa cai dat thong bao: moi truong thieu / sai kieu thi dung gia tri mac dinh */
export const normalizeNotificationPreferences = (value = {}) => {
  const defaults = defaultTypePreferences();
  const incomingTypes = value.typePreferences || {};
  const typePreferences = NOTIFICATION_TYPES.reduce((acc, type) => {
    acc[type] =
      typeof incomingTypes[type] === "boolean" ? incomingTypes[type] : defaults[type];
    return acc;
  }, {});

  return {
    inAppEnabled:
      typeof value.inAppEnabled === "boolean" ? value.inAppEnabled : true,
    emailEnabled:
      typeof value.emailEnabled === "boolean" ? value.emailEnabled : false,
    pushEnabled: typeof value.pushEnabled === "boolean" ? value.pushEnabled : true,
    remindLogEnabled:
      typeof value.remindLogEnabled === "boolean" ? value.remindLogEnabled : true,
    remindLogTime:
      typeof value.remindLogTime === "string" && /^\d{2}:\d{2}$/.test(value.remindLogTime)
        ? value.remindLogTime
        : "20:00",
    lastRemindLogDate: value.lastRemindLogDate || null,
    reportEmailFrequency: REPORT_EMAIL_FREQUENCIES.includes(value.reportEmailFrequency) ? value.reportEmailFrequency : "off",
    typePreferences,
  };
};

/** Cai dat thong bao cua nguoi dung (chua co thi tao mac dinh). Ban luu cu thieu loai thong bao moi thi bo sung luon. */
export const getOrCreateNotificationPreference = async (userId) => {
  const [preference] = await NotificationPreference.findOrCreate({
    where: { userId },
    defaults: normalizeNotificationPreferences(),
  });
  const normalized = normalizeNotificationPreferences(preference.toJSON());
  const storedTypes = preference.typePreferences || {};
  const needsUpdate =
    preference.inAppEnabled !== normalized.inAppEnabled ||
    preference.emailEnabled !== normalized.emailEnabled ||
    preference.pushEnabled !== normalized.pushEnabled ||
    preference.remindLogEnabled !== normalized.remindLogEnabled ||
    preference.remindLogTime !== normalized.remindLogTime ||
    preference.reportEmailFrequency !== normalized.reportEmailFrequency ||
    NOTIFICATION_TYPES.some((type) => storedTypes[type] !== normalized.typePreferences[type]);

  if (needsUpdate) {
    await preference.update(normalized);
  }

  return preference;
};

/** Cap nhat 1 phan cai dat (gop voi cai dat hien tai, ke ca tung loai thong bao) */
export const updateNotificationPreference = async (userId, data) => {
  const preference = await getOrCreateNotificationPreference(userId);
  const normalized = normalizeNotificationPreferences({
    ...preference.toJSON(),
    ...data,
    typePreferences: {
      ...(preference.typePreferences || {}),
      ...(data.typePreferences || {}),
    },
  });
  await preference.update(normalized);
  return preference;
};

/**
 * Tao notification - dung khap noi (cron, controller, ...)
 *
 * Neu goi ben trong DB transaction (dbTx): ban ghi duoc tao trong transaction,
 * con socket + email chi phat SAU KHI COMMIT. Nho vay:
 *   - rollback thi user khong nhan thong bao "ma"
 *   - khong giu khoa vi trong luc cho SMTP
 */
export const createNotification = async (
  userId,
  { type, title, message, severity = "info", relatedEntity = null },
  dbTx = null
) => {
  const preference = await getOrCreateNotificationPreference(userId);
  const typePreferences = preference.typePreferences || defaultTypePreferences();
  // Nguoi dung da tat loai thong bao nay -> khong tao, khong gui
  if (typePreferences[type] === false) return null;

  const shouldCreateInApp = preference.inAppEnabled !== false;
  const shouldSendEmail = preference.emailEnabled === true;
  let notification = null;

  if (shouldCreateInApp) {
    notification = await Notification.create(
      { userId, type, title, message, severity, relatedEntity },
      { transaction: dbTx }
    );
    const payload = {
      id: notification.id,
      type,
      title,
      message,
      severity,
      createdAt: notification.createdAt,
    };
    runAfterCommit(dbTx, () => emitToUser(userId, "notification:new", payload));
  }

  if (preference.pushEnabled !== false) {
    // thong bao day toi dien thoai / trinh duyet (khong chan request neu loi)
    runAfterCommit(dbTx, () =>
      sendPushToUser(userId, { title, body: message, tag: type, url: "/notifications", severity }).catch((err) =>
        logger.warn("Không gửi được thông báo đẩy", { userId, error: err.message })
      )
    );
  }

  // ban sao qua Telegram (neu da lien ket va bat thong bao)
  runAfterCommit(dbTx, () =>
    notifyTelegram(userId, { title, message, severity }).catch((err) =>
      logger.warn("Không gửi được thông báo Telegram", { userId, error: err.message })
    )
  );

  if (shouldSendEmail) {
    runAfterCommit(dbTx, async () => {
      const user = await User.findByPk(userId, { attributes: ["email"] });
      if (!user?.email) return;
      try {
        await sendNotificationEmail({ to: user.email, title, message, severity });
      } catch (err) {
        logger.warn("Không gửi được email thông báo", { userId, error: err.message });
      }
    });
  }

  return notification;
};
