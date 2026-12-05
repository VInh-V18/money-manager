// @ts-check
/**
 * Quyen rieng tu:
 *  - Tai TOAN BO du lieu (ZIP): backup.json (khoi phuc duoc), du lieu khac, CSV giao dich, anh hoa don.
 *  - Xoa tai khoan: xac nhan lai danh tinh -> hen xoa sau 7 ngay (huy duoc) -> job xoa vinh vien.
 */
import JSZip from "jszip";
import { Op } from "sequelize";
import {
  AiChatMessage,
  AiChatSession,
  AiMemory,
  BankAccount,
  BankConnection,
  BankEvent,
  BillSplit,
  CategoryRule,
  NotificationPreference,
  Passkey,
  PushSubscription,
  RefreshToken,
  StoredFile,
  TelegramAccount,
  Transaction,
  User,
  Wallet,
  WalletMember,
  sequelize,
} from "../models/index.js";
import { badRequest, forbiddenError } from "../utils/errors.js";
import { comparePassword } from "../utils/bcrypt.js";
import { formatDate } from "../utils/date.js";
import { exportTransactionsToCsv, exportUserBackupJson } from "./exportService.js";
import { createNotification } from "./notificationService.js";
import { sendNotificationEmail } from "./mailService.js";
import { writeActivityLog } from "./activityLogService.js";
import { logger } from "../utils/logger.js";

export const DELETION_GRACE_DAYS = 7;
/** Khong can mat khau neu vua dang nhap lai trong 10 phut (tai khoan Google/Facebook/GitHub) */
export const RECENT_LOGIN_MS = 10 * 60 * 1000;
export const MAX_EXPORT_FILE_BYTES = 150 * 1024 * 1024;

const EXT = /** @type {Record<string, string>} */ ({ "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp" });

/** @param {any[]} rows */
const plain = (rows) => rows.map((r) => (typeof r?.toJSON === "function" ? r.toJSON() : r));

// Noi dung file DOC-TRUOC.txt trong goi ZIP du lieu ca nhan
const README = (/** @type {string} */ date, /** @type {number} */ files, /** @type {number} */ skipped) =>
  [
    "MONEY MANAGER — DỮ LIỆU CỦA BẠN",
    `Xuất ngày ${date}`,
    "",
    "backup.json          Bản sao lưu đầy đủ: ví, danh mục, giao dịch, ngân sách, mục tiêu, nợ, chi cố định,",
    "                     mẫu, chuyển ví, thông báo, nhật ký. Khôi phục được trong Báo cáo → Sao lưu.",
    "du-lieu-khac.json    Quy tắc phân loại, kết nối ngân hàng, biến động nhận được, tài khoản nhận tiền,",
    "                     chia tiền nhóm, trí nhớ & lịch sử chat AI, Telegram, thiết bị, passkey, cài đặt thông báo.",
    "giao-dich.csv        Toàn bộ giao dịch (mở bằng Excel / Google Sheets).",
    `tep/                 Ảnh hoá đơn, ảnh đại diện (${files} tệp${skipped ? `; ${skipped} tệp bỏ qua vì vượt giới hạn dung lượng` : ""}).`,
    "",
    "Không chứa: mật khẩu, mã 2FA, token phiên, khoá webhook (chỉ lưu dạng băm, không khôi phục được).",
  ].join("\r\n");

/**
 * @param {any} user model User
 * @returns {Promise<{ buffer: Buffer, filename: string }>}
 */
export const buildDataExportZip = async (user) => {
  const userId = user.id;
  const date = formatDate(new Date());
  const zip = new JSZip();

  const backup = await exportUserBackupJson(user);
  zip.file("backup.json", JSON.stringify(backup, null, 2));

  const sessions = await AiChatSession.findAll({ where: { userId }, order: [["id", "ASC"]] });
  const [messages, memories, rules, connections, events, accounts, splits, telegram, devices, passkeys, push, prefs] = await Promise.all([
    sessions.length
      ? AiChatMessage.findAll({ where: { sessionId: sessions.map((/** @type {any} */ s) => s.get("id")) }, order: [["id", "ASC"]] })
      : Promise.resolve([]),
    AiMemory.findAll({ where: { userId }, order: [["id", "ASC"]] }),
    CategoryRule.findAll({ where: { userId }, order: [["id", "ASC"]] }),
    BankConnection.findAll({ where: { userId }, attributes: { exclude: ["tokenHash"] }, order: [["id", "ASC"]] }),
    BankEvent.findAll({ where: { userId }, order: [["id", "ASC"]] }),
    BankAccount.findAll({ where: { userId }, order: [["id", "ASC"]] }),
    BillSplit.findAll({ where: { userId }, order: [["id", "ASC"]] }),
    TelegramAccount.findAll({ where: { userId }, attributes: { exclude: ["linkCodeHash", "linkCodeExpiresAt"] } }),
    RefreshToken.findAll({
      where: { userId },
      attributes: ["id", "deviceName", "browser", "os", "ipAddress", "createdAt", "lastActiveAt", "expiresAt", "revoked", "revokedAt"],
      order: [["id", "ASC"]],
    }),
    Passkey.findAll({ where: { userId }, attributes: { exclude: ["publicKey", "credentialId", "counter"] } }).catch(() => []),
    PushSubscription.findAll({ where: { userId }, attributes: ["id", "kind", "platform", "userAgent", "createdAt"] }).catch(() => []),
    NotificationPreference.findAll({ where: { userId } }),
  ]);
  const extra = {
    exportedAt: new Date().toISOString(),
    aiChatSessions: plain(sessions),
    aiChatMessages: plain(messages),
    aiMemories: plain(memories),
    categoryRules: plain(rules),
    bankConnections: plain(connections),
    bankEvents: plain(events),
    receivingAccounts: plain(accounts),
    billSplits: plain(splits),
    telegram: plain(telegram),
    sessions: plain(devices),
    passkeys: plain(passkeys),
    pushDevices: plain(push),
    notificationPreferences: plain(prefs),
  };
  zip.file("du-lieu-khac.json", JSON.stringify(extra, null, 2));
  // BOM: Excel tren Windows doc dung tieng Viet
  zip.file("giao-dich.csv", `\uFEFF${await exportTransactionsToCsv(userId, "1900-01-01", "2999-12-31")}`);

  /** @type {any[]} */
  const files = await StoredFile.findAll({ where: { userId }, attributes: ["id", "kind", "mimeType", "size"], order: [["createdAt", "ASC"]], raw: true });
  let total = 0;
  let included = 0;
  let skipped = 0;
  for (const f of files) {
    if (total + Number(f.size || 0) > MAX_EXPORT_FILE_BYTES) {
      skipped += 1;
      continue;
    }
    /** @type {any} */
    const row = await StoredFile.findByPk(f.id, { attributes: ["data"] });
    if (!row?.data) continue;
    total += row.data.length;
    included += 1;
    zip.file(`tep/${f.kind}/${f.id}.${EXT[f.mimeType] || "bin"}`, row.data, { binary: true });
  }
  zip.file("DOC-TRUOC.txt", README(date, included, skipped));

  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
  return { buffer, filename: `money-manager-du-lieu-${date}.zip` };
};

// ------------------------------------------------------------ xoa tai khoan
/** @param {any} user */
export const deletionStatus = (user) => ({
  scheduledAt: user.deletionScheduledAt || null,
  graceDays: DELETION_GRACE_DAYS,
});

/**
 * Xac nhan danh tinh: mat khau, HOAC vua dang nhap lai < 10 phut (tai khoan dang nhap bang Google...).
 * @param {any} user @param {{ password?: string, sessionId?: number | null }} input
 */
const assertReauthenticated = async (user, { password, sessionId }) => {
  if (password) {
    /** @type {any} */
    const full = await User.findByPk(user.id, { attributes: ["id", "hashedPassword"] });
    if (!(await comparePassword(password, full.hashedPassword))) throw badRequest("Mật khẩu không đúng");
    return;
  }
  /** @type {any} */
  const session = sessionId ? await RefreshToken.findOne({ where: { id: sessionId, userId: user.id }, attributes: ["createdAt"] }) : null;
  if (!session || Date.now() - new Date(session.createdAt).getTime() > RECENT_LOGIN_MS) {
    throw forbiddenError("Nhập mật khẩu, hoặc đăng nhập lại rồi thực hiện trong 10 phút");
  }
};

/**
 * @param {any} user
 * @param {{ password?: string, confirm: string, sessionId?: number | null, ipAddress?: string }} input
 */
export const scheduleDeletion = async (user, { password, confirm, sessionId, ipAddress }) => {
  if (String(confirm || "").trim().toUpperCase() !== "XOA") throw badRequest('Gõ "XOA" để xác nhận');
  if (user.deletionScheduledAt) return deletionStatus(user);
  await assertReauthenticated(user, { password, sessionId });
  const scheduledAt = new Date(Date.now() + DELETION_GRACE_DAYS * 24 * 60 * 60 * 1000);
  await User.update({ deletionScheduledAt: scheduledAt }, { where: { id: user.id } });
  user.deletionScheduledAt = scheduledAt;
  const when = scheduledAt.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  await writeActivityLog({ userId: user.id, action: "account_deletion_scheduled", entityType: "user", entityId: user.id, payload: { scheduledAt }, ipAddress });
  await createNotification(user.id, {
    type: "system",
    title: "Tài khoản sẽ bị xoá",
    message: `Toàn bộ dữ liệu sẽ bị xoá vĩnh viễn lúc ${when}. Đổi ý? Mở Cài đặt → Quyền riêng tư → Huỷ xoá.`,
    severity: "danger",
  });
  // email luon gui (ke ca khi tat thong bao email): ke xau chiem phien thi chu tai khoan van biet
  if (user.email && !String(user.email).endsWith("@oauth.local")) {
    sendNotificationEmail({
      to: user.email,
      title: "Yêu cầu xoá tài khoản Money Manager",
      message: `Tài khoản của bạn sẽ bị xoá vĩnh viễn lúc ${when}. Nếu không phải bạn yêu cầu, hãy đăng nhập, huỷ xoá trong Cài đặt và đổi mật khẩu ngay.`,
      severity: "danger",
    }).catch((err) => logger.warn(`[account] Không gửi được email xác nhận xoá: ${err.message}`));
  }
  return deletionStatus(user);
};

/** @param {any} user @param {{ ipAddress?: string }} [opts] */
export const cancelDeletion = async (user, { ipAddress } = {}) => {
  if (!user.deletionScheduledAt) return deletionStatus(user);
  await User.update({ deletionScheduledAt: null }, { where: { id: user.id } });
  user.deletionScheduledAt = null;
  await writeActivityLog({ userId: user.id, action: "account_deletion_cancelled", entityType: "user", entityId: user.id, ipAddress });
  await createNotification(user.id, { type: "system", title: "Đã huỷ xoá tài khoản", message: "Tài khoản và dữ liệu của bạn được giữ nguyên.", severity: "success" });
  return deletionStatus(user);
};

/**
 * Xoa VINH VIEN moi du lieu cua 1 nguoi dung (1 transaction DB).
 * Tat kiem tra khoa ngoai trong phien nay: xoa het theo userId nen khong con tham chieu treo.
 * @param {number} userId
 */
export const purgeUser = async (userId) => {
  await sequelize.transaction(async (t) => {
    const walletIds = (await Wallet.findAll({ where: { userId }, attributes: ["id"], paranoid: false, transaction: t })).map((/** @type {any} */ w) => w.get("id"));
    const sessionIds = (await AiChatSession.findAll({ where: { userId }, attributes: ["id"], transaction: t })).map((/** @type {any} */ s) => s.get("id"));
    await sequelize.query("SET FOREIGN_KEY_CHECKS = 0", { transaction: t });
    try {
      // thanh vien cac vi cua nguoi nay (ke ca nguoi khac) + tin nhan chat AI (khoa theo phien)
      if (walletIds.length) await WalletMember.destroy({ where: { walletId: walletIds }, transaction: t });
      if (sessionIds.length) await AiChatMessage.destroy({ where: { sessionId: sessionIds }, transaction: t });
      // giao dich nguoi nay ghi trong so cua nguoi khac (vi chia se): giu cho chu so, bo dau vet nguoi ghi
      await Transaction.update(
        { createdByUserId: null },
        { where: { createdByUserId: userId, userId: { [Op.ne]: userId } }, transaction: t, paranoid: false, hooks: false }
      );
      for (const model of Object.values(sequelize.models)) {
        if (model === User || !model.getAttributes().userId) continue;
        await model.destroy({ where: { userId }, force: true, transaction: t, hooks: false });
      }
      await User.destroy({ where: { id: userId }, transaction: t, hooks: false });
    } finally {
      await sequelize.query("SET FOREIGN_KEY_CHECKS = 1", { transaction: t });
    }
  });
};

/** Job hang ngay: xoa cac tai khoan da het thoi gian cho */
export const purgeScheduledAccounts = async () => {
  /** @type {any[]} */
  const due = await User.findAll({ where: { deletionScheduledAt: { [Op.lte]: new Date() } }, attributes: ["id"], raw: true, limit: 100 });
  let purged = 0;
  for (const u of due) {
    try {
      await purgeUser(u.id);
      purged += 1;
    } catch (err) {
      logger.error(`[account] Xoá tài khoản ${u.id} thất bại: ${/** @type {any} */ (err).message}`);
    }
  }
  return { due: due.length, purged };
};
