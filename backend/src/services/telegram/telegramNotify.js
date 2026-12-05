// @ts-check
/**
 * Kenh thong bao Telegram: gui ban sao moi thong bao (sau khi commit) toi chat da lien ket.
 * Tach rieng khoi bot (khong keo theo AI / giao dich) de notificationService import khong vong.
 */
import { TelegramAccount } from "../../models/index.js";
import { logger } from "../../utils/logger.js";
import { escapeHtml, sendMessage, telegramConfigured } from "./botApi.js";

const ICON = /** @type {Record<string, string>} */ ({ danger: "🔴", warning: "🟠", success: "🟢", info: "🔵" });

/** @param {number} userId @param {{ title: string, message: string, severity?: string }} n */
export const notifyTelegram = async (userId, { title, message, severity = "info" }) => {
  if (!telegramConfigured()) return false;
  /** @type {any} */
  const account = await TelegramAccount.findOne({ where: { userId }, attributes: ["id", "chatId", "notify"] });
  if (!account?.chatId || !account.notify) return false;
  try {
    await sendMessage(account.chatId, `${ICON[severity] || ICON.info} <b>${escapeHtml(title)}</b>\n${escapeHtml(message)}`);
    return true;
  } catch (err) {
    const e = /** @type {any} */ (err);
    // nguoi dung chan bot / xoa chat -> ngung gui (lien ket lai trong Cai dat)
    if (e?.code === 403 || e?.code === 400) {
      await TelegramAccount.update({ chatId: null }, { where: { id: account.id } });
      logger.warn(`[telegram] Bỏ liên kết user ${userId}: ${e.message}`);
    } else {
      logger.warn(`[telegram] Không gửi được thông báo cho user ${userId}: ${e?.message}`);
    }
    return false;
  }
};
