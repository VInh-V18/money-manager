// @ts-check
/**
 * Goi Telegram Bot API (fetch san co cua Node). Kiem thu thay transport bang setTelegramTransportForTesting.
 */
import env from "../../config/env.js";

const TIMEOUT_MS = 10_000;
export const MAX_DOWNLOAD_BYTES = 10 * 1024 * 1024;

/** Da dat TELEGRAM_BOT_TOKEN chua */
export const telegramConfigured = () => Boolean(env.TELEGRAM_BOT_TOKEN);

/** Loi tu Bot API cua Telegram (kem ma loi de xu ly rieng, vd 403 = nguoi dung da chan bot) */
export class TelegramApiError extends Error {
  /** @param {string} message @param {number} code */
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/** @typedef {(method: string, params: Record<string, any>) => Promise<any>} Transport */

/** @type {Transport} */
const httpTransport = async (method, params) => {
  const url = `${env.TELEGRAM_API_BASE}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    /** @type {RequestInit} */
    let init;
    if (params.photo instanceof Buffer) {
      // gui anh (QR) dang multipart
      const form = new FormData();
      for (const [k, v] of Object.entries(params)) {
        if (k === "photo") form.append("photo", new Blob([v], { type: "image/png" }), "vietqr.png");
        else if (v !== undefined) form.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
      }
      init = { method: "POST", body: form, signal: controller.signal };
    } else {
      init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params), signal: controller.signal };
    }
    const res = await fetch(url, init);
    const data = /** @type {any} */ (await res.json().catch(() => ({})));
    if (!data.ok) throw new TelegramApiError(data.description || `Telegram ${method} HTTP ${res.status}`, data.error_code || res.status);
    return data.result;
  } finally {
    clearTimeout(timer);
  }
};

/** @type {Transport} */
let transport = httpTransport;
/** @param {Transport | null} fn */
export const setTelegramTransportForTesting = (fn) => {
  transport = fn || httpTransport;
};

/** @param {string} method @param {Record<string, any>} [params] */
export const callTelegram = (method, params = {}) => {
  if (!telegramConfigured()) throw new TelegramApiError("Chưa cấu hình TELEGRAM_BOT_TOKEN", 503);
  return transport(method, params);
};

/** @param {number | string} chatId @param {string} text @param {Record<string, any>} [extra] */
export const sendMessage = (chatId, text, extra = {}) =>
  callTelegram("sendMessage", { chat_id: chatId, text: text.slice(0, 4096), parse_mode: "HTML", disable_web_page_preview: true, ...extra });

/** @param {number | string} chatId @param {number} messageId @param {string} text @param {Record<string, any>} [extra] */
export const editMessageText = (chatId, messageId, text, extra = {}) =>
  callTelegram("editMessageText", { chat_id: chatId, message_id: messageId, text: text.slice(0, 4096), parse_mode: "HTML", ...extra });

/** @param {string} callbackQueryId @param {string} [text] */
export const answerCallbackQuery = (callbackQueryId, text) =>
  callTelegram("answerCallbackQuery", { callback_query_id: callbackQueryId, ...(text ? { text: text.slice(0, 200) } : {}) });

/** @param {number | string} chatId @param {Buffer} photo @param {string} caption */
export const sendPhoto = (chatId, photo, caption) =>
  callTelegram("sendPhoto", { chat_id: chatId, photo, caption: caption.slice(0, 1024), parse_mode: "HTML" });

/** Tai file nguoi dung gui (anh hoa don) @param {string} fileId @returns {Promise<Buffer>} */
export const downloadFile = async (fileId) => {
  const file = await callTelegram("getFile", { file_id: fileId });
  if (!file?.file_path) throw new TelegramApiError("Không lấy được file từ Telegram", 400);
  if (file.file_size && file.file_size > MAX_DOWNLOAD_BYTES) throw new TelegramApiError("Ảnh quá lớn (tối đa 10MB)", 413);
  if (transport !== httpTransport) return transport("__download", { file_path: file.file_path });
  const res = await fetch(`${env.TELEGRAM_API_BASE}/file/bot${env.TELEGRAM_BOT_TOKEN}/${file.file_path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new TelegramApiError(`Tải file lỗi HTTP ${res.status}`, res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_DOWNLOAD_BYTES) throw new TelegramApiError("Ảnh quá lớn (tối đa 10MB)", 413);
  return buf;
};

/** HTML an toan cho parse_mode=HTML (Telegram nhan &lt; &gt; &amp; &quot; va thuc the so) */
export { escapeHtml } from "../../utils/text.js";
