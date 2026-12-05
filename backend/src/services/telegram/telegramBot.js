// @ts-check
/**
 * Bot Telegram: lien ket tai khoan, nhap nhanh giao dich bang chu / anh hoa don (the xac nhan co nut),
 * xem so du, chi tieu hom nay / thang nay, ma VietQR nhan tien.
 *
 * An toan:
 *  - Webhook xac thuc bang secret_token (controller) + chi xu ly chat rieng (private), bo qua nhom.
 *  - Moi thao tac tren so deu theo userId cua chat da lien ket; xac nhan de xuat di qua confirmAction
 *    (kiem tra chu so huu, khoa vi, so du, ngan sach) giong het nut Xac nhan tren web.
 *  - Ma lien ket dung 1 lan, het han 10 phut, chi luu hash.
 */
import crypto from "crypto";
import { Op } from "sequelize";
import env from "../../config/env.js";
import { Category, TelegramAccount, Transaction, User, Wallet } from "../../models/index.js";
import { badRequest } from "../../utils/errors.js";
import { hashToken } from "../../utils/tokenHash.js";
import { formatMoney } from "../../utils/money.js";
import { formatDate, startOfMonth, today } from "../../utils/date.js";
import { logger } from "../../utils/logger.js";
import { answerCallbackQuery, downloadFile, editMessageText, escapeHtml, sendMessage, sendPhoto, telegramConfigured } from "./botApi.js";
import { draftFromReceipt, draftFromText } from "../../ai/drafts.js";
import { cancelAction, confirmAction } from "../../ai/actions.js";
import { summarizeUserBalances } from "../currencyService.js";
import { receiveQr } from "../vietQrService.js";
import { singleLine } from "../../utils/text.js";

const LINK_TTL_MS = 10 * 60 * 1000;
const AI_PER_MINUTE = 12;

/** Bot duoc bat khi co ca token lan username */
export const telegramEnabled = () => telegramConfigured() && Boolean(env.TELEGRAM_BOT_USERNAME);

// ------------------------------------------------------------ lien ket (tu trang web)
/** @param {number} userId */
export const telegramStatus = async (userId) => {
  /** @type {any} */
  const row = await TelegramAccount.findOne({ where: { userId } });
  return {
    enabled: telegramEnabled(),
    botUsername: env.TELEGRAM_BOT_USERNAME || null,
    linked: Boolean(row?.chatId),
    username: row?.chatId ? row.username : null,
    firstName: row?.chatId ? row.firstName : null,
    notify: row?.notify ?? true,
    linkedAt: row?.chatId ? row.linkedAt : null,
  };
};

/** Ma lien ket dung 1 lan -> deep link t.me/<bot>?start=<ma> @param {number} userId */
export const createLinkCode = async (userId) => {
  if (!telegramEnabled()) throw badRequest("Máy chủ chưa bật bot Telegram (TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME)");
  const code = crypto.randomBytes(12).toString("base64url");
  const expiresAt = new Date(Date.now() + LINK_TTL_MS);
  const [row] = await TelegramAccount.findOrCreate({ where: { userId }, defaults: { userId } });
  await row.update({ linkCodeHash: hashToken(code), linkCodeExpiresAt: expiresAt });
  return { deepLink: `https://t.me/${env.TELEGRAM_BOT_USERNAME}?start=${code}`, expiresAt };
};

/** @param {number} userId @param {{ notify?: boolean }} data */
export const updateTelegramSettings = async (userId, data) => {
  const [row] = await TelegramAccount.findOrCreate({ where: { userId }, defaults: { userId } });
  if (data.notify !== undefined) await row.update({ notify: data.notify });
  return telegramStatus(userId);
};

/** @param {number} userId */
export const unlinkTelegram = async (userId) => {
  /** @type {any} */
  const row = await TelegramAccount.findOne({ where: { userId } });
  if (row?.chatId) {
    const chatId = row.chatId;
    await row.update({ chatId: null, linkCodeHash: null, linkCodeExpiresAt: null, linkedAt: null });
    await sendMessage(chatId, "Đã ngắt kết nối Money Manager khỏi chat này.").catch(() => {});
  }
  return telegramStatus(userId);
};

// ------------------------------------------------------------ chong lap / gioi han
const seenUpdates = new Map();
/** Telegram gui lai update khi webhook cham/loi -> bo qua update da xu ly @param {number} id */
const alreadySeen = (id) => {
  if (seenUpdates.has(id)) return true;
  seenUpdates.set(id, Date.now());
  if (seenUpdates.size > 2000) seenUpdates.delete(seenUpdates.keys().next().value);
  return false;
};

/** @type {Map<string, number[]>} */
const aiCalls = new Map();
/** Toi da AI_PER_MINUTE lan goi AI / phut / chat (bao ve ngan sach LLM) @param {number} chatId */
const allowAi = (chatId) => {
  const key = String(chatId);
  const now = Date.now();
  // Cac lan goi AI trong 60 giay gan nhat cua chat nay (gioi han tan suat don gian trong RAM)
  const recent = (aiCalls.get(key) || []).filter((t) => now - t < 60_000);
  if (recent.length >= AI_PER_MINUTE) return false;
  recent.push(now);
  aiCalls.set(key, recent);
  if (aiCalls.size > 5000) aiCalls.clear();
  return true;
};

/** Chi dung trong test: xoa trang thai trong RAM (gioi han tan suat, ban nhap...) */
export const resetTelegramStateForTesting = () => {
  seenUpdates.clear();
  aiCalls.clear();
};

// ------------------------------------------------------------ noi dung tin nhan
const HELP = [
  "<b>Money Manager trên Telegram</b>",
  "",
  "Gõ như nói chuyện để ghi nhanh, ví dụ:",
  "• <code>cafe 45k</code>",
  "• <code>lương tháng 12 15tr</code>",
  "• <code>đổ xăng 80k hôm qua</code>",
  "📷 Gửi ảnh hoá đơn để AI đọc số tiền.",
  "Mỗi lần ghi đều có nút ✅ xác nhận trước khi vào sổ.",
  "",
  "/sodu — số dư các ví",
  "/homnay — thu chi hôm nay",
  "/thang — tổng kết tháng này",
  "/qr 50000 tien an — mã VietQR nhận tiền",
  "/ngat — ngắt kết nối",
].join("\n");

const NOT_LINKED = [
  "Chào bạn! Bot này cần được kết nối với tài khoản Money Manager.",
  "Mở ứng dụng → <b>Cài đặt → Telegram → Kết nối</b>, rồi bấm Start tại đây.",
].join("\n");

/** @param {any} preview */
const renderPreview = (preview) => {
  const lines = [`<b>${escapeHtml(preview?.title || "Đề xuất")}</b>`];
  for (const f of preview?.fields || []) lines.push(`${escapeHtml(f.label)}: ${escapeHtml(f.value)}`);
  for (const w of preview?.warnings || []) lines.push(`⚠️ ${escapeHtml(w)}`);
  return lines.join("\n");
};

/** @param {number} actionId */
const confirmKeyboard = (actionId) => ({
  inline_keyboard: [
    [
      { text: "✅ Ghi vào sổ", callback_data: `ok:${actionId}` },
      { text: "✖ Huỷ", callback_data: `no:${actionId}` },
    ],
  ],
});

// ------------------------------------------------------------ lenh
/** @param {number} userId */
const balancesText = async (userId) => {
  /** @type {any[]} */
  const wallets = await Wallet.findAll({ where: { userId, isActive: true }, order: [["id", "ASC"]], raw: true });
  if (!wallets.length) return "Bạn chưa có ví nào.";
  const summary = await summarizeUserBalances(userId, wallets);
  const lines = wallets.map((w) => `• ${escapeHtml(w.name)}: <b>${escapeHtml(formatMoney(w.balance, w.currency))}</b>`);
  lines.push("", `Tổng (${summary.baseCurrency}): <b>${escapeHtml(formatMoney(summary.totalBalance, summary.baseCurrency))}</b>`);
  return ["💰 <b>Số dư</b>", ...lines].join("\n");
};

/** @param {number} userId @param {string} from @param {string} to */
const sumsBetween = async (userId, from, to) => {
  /** @type {any[]} */
  const rows = await Transaction.findAll({
    where: { userId, transactionDate: { [Op.between]: [from, to] } },
    attributes: ["id", "type", "amount", "baseAmount", "description", "categoryId", "transactionTime"],
    include: [{ model: Category, attributes: ["name"] }],
    order: [["transactionDate", "DESC"], ["id", "DESC"]],
    limit: 2000,
  });
  // So tien quy doi tien te chinh (giao dich cu thieu baseAmount thi dung amount)
  const value = (/** @type {any} */ t) => Number(t.baseAmount ?? t.amount);
  const income = rows.filter((t) => t.type === "income").reduce((s, t) => s + value(t), 0);
  const expense = rows.filter((t) => t.type === "expense").reduce((s, t) => s + value(t), 0);
  return { rows, income, expense };
};

/** @param {number} userId */
const todayText = async (userId) => {
  const day = formatDate(today());
  const { rows, income, expense } = await sumsBetween(userId, day, day);
  /** @type {any} */
  const user = await User.findByPk(userId, { attributes: ["baseCurrency"] });
  const cur = user?.baseCurrency || "VND";
  const lines = [`📅 <b>Hôm nay ${day.split("-").reverse().join("/")}</b>`, `Thu: <b>${formatMoney(income, cur)}</b> · Chi: <b>${formatMoney(expense, cur)}</b>`];
  if (!rows.length) lines.push("", "Chưa có giao dịch nào.");
  for (const t of rows.slice(0, 10)) {
    const sign = t.type === "income" ? "+" : "−";
    lines.push(`${sign}${formatMoney(t.amount, cur)} ${escapeHtml(t.description || t.Category?.name || "")}`.trim());
  }
  if (rows.length > 10) lines.push(`… và ${rows.length - 10} giao dịch khác`);
  return lines.join("\n");
};

/** @param {number} userId */
const monthText = async (userId) => {
  const from = formatDate(startOfMonth(today()));
  const to = formatDate(today());
  const { rows, income, expense } = await sumsBetween(userId, from, to);
  /** @type {any} */
  const user = await User.findByPk(userId, { attributes: ["baseCurrency"] });
  const cur = user?.baseCurrency || "VND";
  /** @type {Map<string, number>} */
  const byCategory = new Map();
  for (const t of rows.filter((r) => r.type === "expense")) {
    const name = t.Category?.name || "Chưa phân loại";
    byCategory.set(name, (byCategory.get(name) || 0) + Number(t.baseAmount ?? t.amount));
  }
  const top = [...byCategory.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return [
    `📊 <b>Tháng này</b> (${from.slice(8, 10)}–${to.slice(8, 10)}/${to.slice(5, 7)})`,
    `Thu: <b>${formatMoney(income, cur)}</b>`,
    `Chi: <b>${formatMoney(expense, cur)}</b>`,
    `Còn lại: <b>${formatMoney(income - expense, cur)}</b>`,
    ...(top.length ? ["", "Chi nhiều nhất:", ...top.map(([n, v]) => `• ${escapeHtml(n)}: ${formatMoney(v, cur)}`)] : []),
  ].join("\n");
};

/** "/qr 50000 tien an" | "/qr 50k cafe" -> { so tien, noi dung } @param {string} args */
export const parseQrArgs = (args) => {
  const text = args.trim();
  // chi dung regex cho phan so tien (+ don vi) o dau chuoi; phan con lai cat bang slice -> khong co
  // backtrack da thuc voi chuoi nhieu khoang trang / xuong dong. Sau so tien phai la khoang trang hoac het.
  const m = /^(\d[\d.,]*)(?:\s*(k|nghin|ngan|tr|trieu|m)\b)?/i.exec(text);
  const rest = m ? text.slice(m[0].length) : "";
  if (!m || (rest && !/^\s/.test(rest))) return { amount: null, message: text || null };
  const base = Number(m[1].replace(/[.,](?=\d{3}\b)/g, "").replace(",", "."));
  // Hau to don vi: k / nghin / ngan = nghin, tr / trieu / m = trieu
  const unit = (m[2] || "").toLowerCase();
  const mult = ["k", "nghin", "ngan"].includes(unit) ? 1000 : ["tr", "trieu", "m"].includes(unit) ? 1_000_000 : 1;
  const amount = Number.isFinite(base) && base > 0 ? Math.round(base * mult) : null;
  return { amount, message: rest.trim() || null };
};

// ------------------------------------------------------------ xu ly update
/** @param {any} msg @param {string} code */
const linkChat = async (msg, code) => {
  const chatId = msg.chat.id;
  /** @type {any} */
  const row = await TelegramAccount.findOne({
    where: { linkCodeHash: hashToken(code), linkCodeExpiresAt: { [Op.gt]: new Date() } },
  });
  if (!row) return sendMessage(chatId, "Mã kết nối không đúng hoặc đã hết hạn (10 phút). Hãy bấm Kết nối lại trong Cài đặt.");
  // 1 chat chi gan 1 tai khoan: chat nay dang gan tai khoan khac -> chuyen sang tai khoan moi
  await TelegramAccount.update({ chatId: null, linkedAt: null }, { where: { chatId, id: { [Op.ne]: row.id } } });
  await row.update({
    chatId,
    username: msg.from?.username?.slice(0, 64) ?? null,
    firstName: msg.from?.first_name?.slice(0, 64) ?? null,
    linkCodeHash: null,
    linkCodeExpiresAt: null,
    linkedAt: new Date(),
  });
  /** @type {any} */
  const user = await User.findByPk(row.userId, { attributes: ["displayName", "username", "email"] });
  const who = user?.displayName || user?.username || "bạn";
  return sendMessage(chatId, `✅ Đã kết nối với tài khoản của <b>${escapeHtml(who)}</b>.\n\n${HELP}`);
};

/** @param {any} account @param {any} msg */
const handlePhoto = async (account, msg) => {
  const chatId = msg.chat.id;
  if (!allowAi(chatId)) return sendMessage(chatId, "Bạn gửi hơi nhanh — đợi một phút rồi thử lại nhé.");
  const photo = [...msg.photo].sort((a, b) => (b.file_size || 0) - (a.file_size || 0))[0];
  await sendMessage(chatId, "🔎 Đang đọc hoá đơn…");
  const buffer = await downloadFile(photo.file_id);
  const { action } = await draftFromReceipt(account.userId, { buffer });
  return sendMessage(chatId, renderPreview(action.preview), { reply_markup: confirmKeyboard(action.id) });
};

/** @param {any} account @param {any} msg @param {string} text */
const handleText = async (account, msg, text) => {
  const chatId = msg.chat.id;
  const [rawCmd, ...rest] = text.split(/\s+/);
  const cmd = rawCmd.startsWith("/") ? rawCmd.slice(1).split("@")[0].toLowerCase() : null;
  const args = rest.join(" ");
  const userId = account.userId;
  switch (cmd) {
    case "start":
    case "help":
    case "trogiup":
      return sendMessage(chatId, HELP);
    case "sodu":
    case "balance":
      return sendMessage(chatId, await balancesText(userId));
    case "homnay":
    case "today":
      return sendMessage(chatId, await todayText(userId));
    case "thang":
    case "month":
      return sendMessage(chatId, await monthText(userId));
    case "qr": {
      const { amount, message } = parseQrArgs(args);
      const qr = await receiveQr(userId, { amount, message });
      const png = Buffer.from(qr.dataUrl.split(",")[1], "base64");
      const caption = [
        `<b>${escapeHtml(qr.account.bankName)}</b> · ${escapeHtml(qr.account.accountNumber)}`,
        qr.amount ? `Số tiền: <b>${formatMoney(qr.amount, "VND")}</b>` : null,
        qr.message ? `Nội dung: ${escapeHtml(qr.message)}` : null,
      ]
        .filter(Boolean)
        .join("\n");
      return sendPhoto(chatId, png, caption);
    }
    case "ngat":
    case "unlink":
      await account.update({ chatId: null, linkedAt: null });
      return sendMessage(chatId, "Đã ngắt kết nối. Kết nối lại bất cứ lúc nào trong Cài đặt của ứng dụng.");
    case null:
      break;
    default:
      return sendMessage(chatId, `Không hiểu lệnh /${escapeHtml(cmd)}.\n\n${HELP}`);
  }
  // cau tu nhien -> the xac nhan (khong ghi ngay)
  if (text.length > 500) return sendMessage(chatId, "Câu hơi dài — hãy gõ ngắn gọn, ví dụ: <code>cafe 45k</code>");
  if (!allowAi(chatId)) return sendMessage(chatId, "Bạn gửi hơi nhanh — đợi một phút rồi thử lại nhé.");
  const { action } = await draftFromText(userId, text);
  return sendMessage(chatId, renderPreview(action.preview), { reply_markup: confirmKeyboard(action.id) });
};

/** @param {any} cq */
const handleCallback = async (cq) => {
  const chatId = cq.message?.chat?.id;
  /** @type {any} */
  const account = chatId ? await TelegramAccount.findOne({ where: { chatId } }) : null;
  if (!account) return answerCallbackQuery(cq.id, "Chat chưa kết nối tài khoản");
  const m = String(cq.data || "").match(/^(ok|no):(\d+)$/);
  if (!m) return answerCallbackQuery(cq.id);
  const id = Number(m[2]);
  const original = escapeHtml(cq.message?.text || "");
  try {
    if (m[1] === "ok") {
      await confirmAction(account.userId, id);
      await editMessageText(chatId, cq.message.message_id, `${original}\n\n✅ <b>Đã ghi vào sổ</b>`);
      return answerCallbackQuery(cq.id, "Đã ghi");
    }
    await cancelAction(account.userId, id);
    await editMessageText(chatId, cq.message.message_id, `${original}\n\n✖ Đã huỷ`);
    return answerCallbackQuery(cq.id, "Đã huỷ");
  } catch (err) {
    // vd khong du so du / het han / da xu ly: bao ngan gon, giu nut de thu lai neu con hieu luc
    return answerCallbackQuery(cq.id, String(/** @type {any} */ (err)?.message || "Không thực hiện được"));
  }
};

/**
 * Xu ly 1 update tu webhook. Khong nem loi ra ngoai: Telegram gui lai neu webhook tra loi loi.
 * @param {any} update
 */
export const handleUpdate = async (update) => {
  if (!update || typeof update.update_id !== "number" || alreadySeen(update.update_id)) return;
  let chatId = null;
  try {
    if (update.callback_query) return await handleCallback(update.callback_query);
    const msg = update.message;
    if (!msg?.chat || msg.chat.type !== "private") return; // nhom/kenh: khong lo so lieu tai chinh
    chatId = msg.chat.id;
    const text = String(msg.text || msg.caption || "").trim();
    const start = text.match(/^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{8,64})$/);
    if (start) return await linkChat(msg, start[1]);

    /** @type {any} */
    const account = await TelegramAccount.findOne({ where: { chatId } });
    if (!account) return await sendMessage(chatId, NOT_LINKED);
    await account.update({ lastMessageAt: new Date() });
    if (Array.isArray(msg.photo) && msg.photo.length) return await handlePhoto(account, msg);
    if (!text) return await sendMessage(chatId, "Gửi chữ (vd <code>cafe 45k</code>) hoặc ảnh hoá đơn nhé.");
    return await handleText(account, msg, text);
  } catch (err) {
    const message = String(/** @type {any} */ (err)?.message || err);
    logger.warn(`[telegram] Lỗi xử lý update ${update.update_id}: ${singleLine(message)}`);
    if (chatId) await sendMessage(chatId, `⚠️ ${escapeHtml(message.slice(0, 300))}`).catch(() => {});
  }
};

/** Dang ky webhook + menu lenh (idempotent) - goi khi khoi dong neu da cau hinh */
export const ensureTelegramWebhook = async () => {
  if (!telegramConfigured() || !env.API_PUBLIC_URL) return false;
  const { callTelegram } = await import("./botApi.js");
  await callTelegram("setWebhook", {
    url: `${env.API_PUBLIC_URL.replace(/\/+$/, "")}/api/telegram/webhook`,
    secret_token: env.TELEGRAM_WEBHOOK_SECRET,
    allowed_updates: ["message", "callback_query"],
    drop_pending_updates: false,
  });
  await callTelegram("setMyCommands", {
    commands: [
      { command: "sodu", description: "Số dư các ví" },
      { command: "homnay", description: "Thu chi hôm nay" },
      { command: "thang", description: "Tổng kết tháng này" },
      { command: "qr", description: "Mã VietQR nhận tiền: /qr 50k nội dung" },
      { command: "help", description: "Hướng dẫn" },
      { command: "ngat", description: "Ngắt kết nối" },
    ],
  });
  return true;
};
