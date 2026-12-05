// @ts-check
/**
 * Tu dong ghi giao dich tu bien dong so du ngan hang qua dich vu trung gian (SePay / Casso).
 *
 *   ngan hang -> SePay/Casso -> POST /api/bank-webhooks/:provider/:token -> giao dich trong vi
 *
 * - Xac thuc: token bi mat 192 bit trong URL (hoac header Apikey / secure-token), chi luu hash.
 * - Khong trung: unique (userId, provider, externalId) + idempotencyKey cua giao dich.
 * - Giao dich da nhap tay (cung vi, loai, so tien, +-1 ngay, chua lien ket) -> lien ket, khong ghi trung.
 * - Danh muc: quy tac tu phan loai cua nguoi dung -> tu khoa chung (khong goi LLM: webhook phai nhanh).
 */
import crypto from "crypto";
import { Op } from "sequelize";
import { BankConnection, BankEvent, Category, Transaction, Wallet } from "../models/index.js";
import { BANK_PROVIDERS } from "../models/BankConnection.js";
import { AppError, badRequest, notFoundError } from "../utils/errors.js";
import { MAX_AMOUNT, formatMoney } from "../utils/money.js";
import { hashToken } from "../utils/tokenHash.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { createTransactionWithBalance } from "./transactionService.js";
import { matchCategoryRule, recordRuleHits } from "./categoryRuleService.js";
import { classifyByKeywords } from "../ai/classify.js";
import { createNotification } from "./notificationService.js";
import { recordDebtPayment } from "./debtService.js";
import { findDebtByPaymentText } from "./vietQrService.js";
import { getUserBaseCurrency } from "./currencyService.js";
import { notifyWalletChanged } from "./sharedWalletService.js";

export const MAX_CONNECTIONS_PER_USER = 10;
const TOKEN_PREFIX = "mmw_";

/** Token webhook moi: tien to + 24 byte ngau nhien (chi hien 1 lan, DB chi luu ban hash) */
const newToken = () => `${TOKEN_PREFIX}${crypto.randomBytes(24).toString("base64url")}`;

/**
 * @typedef {{ externalId: string, accountNumber: string | null, bankName: string | null, type: "income" | "expense",
 *   amount: number, description: string | null, reference: string | null, balanceAfter: number | null,
 *   occurredDate: string, occurredTime: string | null }} NormalizedEvent
 */

// ------------------------------------------------------------ parse payload
/** "2026-12-05 14:02:37" / "2026-12-05T14:02:37+07:00" / "05/12/2026 14:02" -> { date, time } (gio VN) @param {unknown} value */
export const parseProviderDate = (value) => {
  const raw = String(value ?? "").trim();
  let m = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    // co mui gio khac +07 -> doi ve gio VN
    if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(raw) && !/\+07:?00$/.test(raw)) {
      const d = new Date(raw);
      if (!Number.isNaN(d.getTime())) {
        const vn = new Date(d.getTime() + 7 * 3600_000).toISOString();
        return { date: vn.slice(0, 10), time: vn.slice(11, 19) };
      }
    }
    return { date: `${m[1]}-${m[2]}-${m[3]}`, time: m[4] ? `${m[4]}:${m[5]}:${m[6] || "00"}` : null };
  }
  m = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return { date: `${m[3]}-${m[2]}-${m[1]}`, time: m[4] ? `${m[4]}:${m[5]}:${m[6] || "00"}` : null };
  return null;
};

/** @param {unknown} v */
const str = (v, max = 255) => {
  const s = v === null || v === undefined ? "" : String(v).trim();
  return s ? s.slice(0, max) : null;
};
/** @param {unknown} v */
const num = (v) => {
  if (typeof v === "number") return v;
  const n = Number(String(v ?? "").replace(/[,\s]/g, ""));
  return Number.isFinite(n) ? n : NaN;
};

/**
 * @param {Record<string, any>} item
 * @param {{ id: unknown, amount: number, type?: "income" | "expense", date: unknown, account: unknown, bank: unknown, description: unknown, reference: unknown, balance: unknown }} f
 * @returns {NormalizedEvent}
 */
const buildEvent = (item, f) => {
  const externalId = str(f.id, 100);
  if (!externalId) throw badRequest("Thiếu mã giao dịch (id)");
  if (!Number.isFinite(f.amount) || f.amount === 0) throw badRequest(`Giao dịch ${externalId}: số tiền không hợp lệ`);
  const amount = Math.round(Math.abs(f.amount) * 100) / 100;
  if (amount > MAX_AMOUNT) throw badRequest(`Giao dịch ${externalId}: số tiền quá lớn`);
  const when = parseProviderDate(f.date);
  if (!when) throw badRequest(`Giao dịch ${externalId}: ngày không hợp lệ`);
  const balance = num(f.balance);
  return {
    externalId,
    accountNumber: str(f.account, 40),
    bankName: str(f.bank, 60),
    type: f.type ?? (f.amount > 0 ? "income" : "expense"),
    amount,
    description: str(f.description),
    reference: str(f.reference, 100),
    balanceAfter: Number.isFinite(balance) ? balance : null,
    occurredDate: when.date,
    occurredTime: when.time,
  };
};

/**
 * Chuan hoa payload cua tung nha cung cap.
 * SePay: 1 giao dich / request { id, gateway, transactionDate, accountNumber, subAccount, content,
 *   transferType: in|out, transferAmount, accumulated, referenceCode, description }
 * Casso v1: { error, data: [{ id, tid, description, amount (+/-), cusum_balance, when, bank_sub_acc_id, bankName }] }
 * Casso v2: { error, data: { id, reference, description, amount (+/-), runningBalance, transactionDateTime, accountNumber, bankName } }
 * @param {string} provider
 * @param {any} body
 * @returns {NormalizedEvent[]}
 */
export const parseWebhookPayload = (provider, body) => {
  if (!body || typeof body !== "object") throw badRequest("Payload không hợp lệ");
  if (provider === "sepay") {
    const t = String(body.transferType || "").toLowerCase();
    if (t !== "in" && t !== "out") throw badRequest("transferType phải là in/out");
    return [
      buildEvent(body, {
        id: body.id,
        amount: num(body.transferAmount),
        type: t === "in" ? "income" : "expense",
        date: body.transactionDate,
        account: body.subAccount || body.accountNumber,
        bank: body.gateway,
        description: body.content || body.description,
        reference: body.referenceCode,
        balance: body.accumulated,
      }),
    ];
  }
  if (provider === "casso") {
    const items = Array.isArray(body.data) ? body.data : body.data && typeof body.data === "object" ? [body.data] : [];
    if (!items.length) return [];
    if (items.length > 200) throw badRequest("Tối đa 200 giao dịch mỗi lần gửi");
    return items.map((/** @type {any} */ it) =>
      buildEvent(it, {
        id: it.id ?? it.tid,
        amount: num(it.amount),
        date: it.transactionDateTime ?? it.when,
        account: it.accountNumber ?? it.bank_sub_acc_id ?? it.subAccId,
        bank: it.bankAbbreviation ?? it.bankName,
        description: it.description,
        reference: it.reference ?? it.tid,
        balance: it.runningBalance ?? it.cusum_balance,
      })
    );
  }
  throw badRequest("Nhà cung cấp không được hỗ trợ");
};

// ------------------------------------------------------------ xu ly su kien
/** @param {any} connection @param {string | null} accountNumber */
const walletIdFor = (connection, accountNumber) => {
  const map = Array.isArray(connection.accountMap) ? connection.accountMap : [];
  // So tai khoan chi giu chu so de so khop (bo khoang trang, dau cham...)
  const digits = (/** @type {unknown} */ v) => String(v ?? "").replace(/\D/g, "");
  const hit = accountNumber ? map.find((/** @type {any} */ m) => digits(m.accountNumber) && digits(m.accountNumber) === digits(accountNumber)) : null;
  return hit?.walletId ?? connection.walletId ?? null;
};

/** @param {number} userId @param {NormalizedEvent} ev @param {number} walletId */
const findManualTwin = async (userId, ev, walletId) => {
  const from = new Date(`${ev.occurredDate}T00:00:00Z`);
  // Ngay lech d ngay so voi ngay phat sinh (khop giao dich nhap tay lech toi da 1 ngay)
  const day = (/** @type {number} */ d) => new Date(from.getTime() + d * 86400_000).toISOString().slice(0, 10);
  /** @type {any[]} */
  const candidates = await Transaction.findAll({
    where: { userId, walletId, type: ev.type, amount: ev.amount, transactionDate: { [Op.between]: [day(-1), day(1)] } },
    attributes: ["id", "metadata", "transactionDate"],
    order: [["transactionDate", "ASC"], ["id", "ASC"]],
    limit: 20,
  });
  const manual = candidates.filter((t) => {
    const meta = typeof t.metadata === "string" ? JSON.parse(t.metadata || "null") : t.metadata;
    return !meta?.source; // nhap tay (khong phai sao ke / webhook / co dinh)
  });
  if (!manual.length) return null;
  const linked = new Set(
    (await BankEvent.findAll({ where: { transactionId: manual.map((t) => t.id) }, attributes: ["transactionId"], raw: true })).map(
      (/** @type {any} */ e) => e.transactionId
    )
  );
  // uu tien dung ngay
  const free = manual.filter((t) => !linked.has(t.id));
  return free.find((t) => t.transactionDate === ev.occurredDate) || free[0] || null;
};

/** @param {number} userId @param {NormalizedEvent} ev @param {number} walletId */
const pickCategory = async (userId, ev, walletId) => {
  if (!ev.description) return null;
  const rule = await matchCategoryRule(userId, { description: ev.description, type: ev.type, amount: ev.amount, walletId });
  if (rule) return { categoryId: rule.categoryId, ruleId: rule.ruleId };
  /** @type {any[]} */
  const categories = await Category.findAll({ where: { userId, type: ev.type }, attributes: ["id", "name", "type"], raw: true });
  const byKeyword = classifyByKeywords(ev.description, categories);
  return byKeyword ? { categoryId: byKeyword.id, ruleId: null } : null;
};

/**
 * Ghi 1 su kien thanh giao dich (hoac lien ket / bo qua). Goi lai voi su kien "failed" de thu lai.
 * @param {any} connection
 * @param {NormalizedEvent} ev
 * @param {any} [existing] BankEvent da co (thu lai)
 * @returns {Promise<{ status: string, eventId: number, transactionId?: number | null, duplicate?: boolean }>}
 */
const processEvent = async (connection, ev, existing = null) => {
  const userId = connection.userId;
  const walletId = walletIdFor(connection, ev.accountNumber);
  const base = { userId, connectionId: connection.id, provider: connection.provider, ...ev, walletId };

  /** @param {Record<string, any>} fields */
  const saveEvent = async (fields, dbTx = undefined) => {
    if (existing) {
      await existing.update({ ...base, ...fields }, { transaction: dbTx });
      return existing;
    }
    return BankEvent.create({ ...base, ...fields }, { transaction: dbTx });
  };

  if (!walletId) {
    const event = await saveEvent({ status: "ignored", error: `Tài khoản ${ev.accountNumber || "?"} chưa gắn với ví nào` });
    return { status: "ignored", eventId: event.id };
  }
  const wallet = await Wallet.findOne({ where: { id: walletId, userId } });
  if (!wallet || !wallet.get("isActive") || String(wallet.get("currency") || "VND").toUpperCase() !== "VND") {
    const reason = !wallet ? "Ví đích không còn tồn tại" : !wallet.get("isActive") ? `Ví "${wallet.get("name")}" đã tắt` : `Ví "${wallet.get("name")}" không dùng VND`;
    const event = await saveEvent({ status: "failed", error: reason });
    return { status: "failed", eventId: event.id };
  }

  // tien vao co ma doi soat VietQR cua khoan "nguoi khac no minh" -> gach no (khong vuot so con lai)
  /** @type {any} */
  const debt = ev.type === "income" ? await findDebtByPaymentText(userId, ev.description) : null;
  const payDebt =
    debt && ev.amount <= Number(debt.amount) - Number(debt.paidAmount || 0) + 0.001 && (await getUserBaseCurrency(userId)) === "VND";

  if (!payDebt && connection.matchManual) {
    const twin = await findManualTwin(userId, ev, walletId);
    if (twin) {
      const event = await saveEvent({ status: "matched", transactionId: twin.id, error: null });
      return { status: "matched", eventId: event.id, transactionId: twin.id };
    }
  }

  const category = !payDebt && connection.autoCategorize ? await pickCategory(userId, ev, walletId) : null;
  // Metadata gan vao giao dich tao tu webhook (truy nguoc su kien ngan hang, chong nhap trung)
  const bankMeta = (/** @type {number} */ eventId) => ({
    provider: connection.provider,
    bankEventId: eventId,
    ...(ev.reference ? { importRef: ev.reference } : {}),
  });
  const idempotencyKey = `bank:${connection.provider}:${ev.externalId}`.slice(0, 100);
  try {
    const result = await withTransaction(async (/** @type {any} */ dbTx) => {
      const event = await saveEvent({ status: "imported", error: null, debtId: payDebt ? debt.id : null }, dbTx);
      let tx;
      /** @type {{ title: string, message: string }} */
      let note;
      if (payDebt) {
        const paid = await recordDebtPayment(
          userId,
          debt.id,
          { amount: ev.amount, walletId, payDate: ev.occurredDate, note: ev.description },
          dbTx,
          { idempotencyKey, transactionTime: ev.occurredTime, metadata: bankMeta(event.id) }
        );
        tx = paid.transaction;
        const left = Number(paid.debt.amount) - Number(paid.debt.paidAmount || 0);
        note = {
          title: `${debt.personName} đã trả ${formatMoney(ev.amount, "VND")}`,
          message: [debt.note || "Khoản nợ", left > 0.001 ? `còn ${formatMoney(left, "VND")}` : "đã trả đủ", `Ví ${wallet.get("name")}`].join(" · "),
        };
      } else {
        tx = await createTransactionWithBalance(
          userId,
          {
            walletId,
            categoryId: category?.categoryId ?? null,
            type: ev.type,
            subType: "regular",
            amount: ev.amount,
            description: ev.description || (ev.type === "income" ? "Tiền vào tài khoản" : "Tiền ra tài khoản"),
            transactionDate: ev.occurredDate,
            transactionTime: ev.occurredTime,
            idempotencyKey,
            metadata: { source: "bank_webhook", ...bankMeta(event.id) },
          },
          dbTx,
          // so lieu that tu ngan hang: khong chan vi am / ngan sach
          { allowNegative: true, enforceBudget: false }
        );
        const sign = ev.type === "income" ? "+" : "−";
        const categoryName = category ? (await Category.findByPk(category.categoryId, { attributes: ["name"], transaction: dbTx }))?.get("name") : null;
        note = {
          title: `${ev.bankName || "Ngân hàng"}: ${sign}${formatMoney(ev.amount, "VND")}`,
          message: [ev.description || "(không có nội dung)", `Ví ${wallet.get("name")}`, categoryName || "Chưa phân loại"].join(" · "),
        };
      }
      await event.update({ transactionId: tx.id }, { transaction: dbTx });
      if (connection.notify) {
        await createNotification(
          userId,
          /** @type {any} */ ({
            type: "bank_transaction",
            ...note,
            severity: ev.type === "income" ? "success" : "info",
            relatedEntity: payDebt ? { type: "debt", id: debt.id } : { type: "transaction", id: tx.id },
          }),
          dbTx
        );
      }
      return { status: "imported", eventId: event.id, transactionId: tx.id, ...(payDebt ? { debtId: debt.id } : {}) };
    });
    if (category?.ruleId) await recordRuleHits(new Map([[category.ruleId, 1]]));
    await notifyWalletChanged([walletId], { entity: "transaction", action: "create", ids: [result.transactionId] });
    return result;
  } catch (err) {
    if (/** @type {any} */ (err)?.name === "SequelizeUniqueConstraintError") throw err; // trung -> xu ly o tren
    existing = existing ? await existing.reload() : await BankEvent.findOne({ where: { userId, provider: connection.provider, externalId: ev.externalId } });
    const event = await saveEvent({ status: "failed", error: String(/** @type {any} */ (err)?.message || err).slice(0, 255), transactionId: null, debtId: null });
    return { status: "failed", eventId: event.id };
  }
};

/**
 * Nhan webhook: xac thuc token, chuan hoa, ghi tung giao dich (khong trung).
 * @param {string} provider
 * @param {string | null | undefined} token
 * @param {any} body
 */
export const handleWebhook = async (provider, token, body) => {
  if (!BANK_PROVIDERS.includes(provider)) throw notFoundError("Không hỗ trợ nhà cung cấp này");
  if (!token || !token.startsWith(TOKEN_PREFIX) || token.length > 100) throw new AppError("Token webhook không hợp lệ", 401);
  /** @type {any} */
  const connection = await BankConnection.findOne({ where: { tokenHash: hashToken(token) } });
  if (!connection || connection.provider !== provider) throw new AppError("Token webhook không hợp lệ", 401);
  if (!connection.isActive) return { accepted: 0, skipped: "Kết nối đang tạm tắt" };

  let events;
  try {
    events = parseWebhookPayload(provider, body);
  } catch (err) {
    await connection.update({ lastError: String(/** @type {any} */ (err).message).slice(0, 255) });
    throw err;
  }

  const results = [];
  for (const ev of events) {
    const existing = await BankEvent.findOne({ where: { userId: connection.userId, provider, externalId: ev.externalId } });
    if (existing && existing.get("status") !== "failed") {
      results.push({ status: "duplicate", eventId: existing.get("id") });
      continue;
    }
    try {
      results.push(await processEvent(connection, ev, existing));
    } catch (err) {
      // 2 request cung giao dich chay dong thoi: request sau dung unique index -> coi la trung
      if (/** @type {any} */ (err)?.name === "SequelizeUniqueConstraintError") results.push({ status: "duplicate" });
      else throw err;
    }
  }
  const failed = results.find((r) => r.status === "failed");
  const fresh = results.filter((r) => r.status !== "duplicate").length;
  if (fresh) await connection.increment("eventCount", { by: fresh });
  await connection.update({
    lastEventAt: new Date(),
    lastError: failed ? (await BankEvent.findByPk(failed.eventId, { attributes: ["error"] }))?.get("error") ?? null : null,
  });
  /** @type {Record<string, number>} */
  const summary = {};
  for (const r of results) summary[r.status] = (summary[r.status] || 0) + 1;
  return { accepted: results.length, ...summary };
};

// ------------------------------------------------------------ quan ly ket noi
/** @param {any} c */
const serializeConnection = (c) => ({
  id: c.id,
  provider: c.provider,
  name: c.name,
  tokenHint: c.tokenHint,
  walletId: c.walletId,
  accountMap: Array.isArray(c.accountMap) ? c.accountMap : [],
  autoCategorize: c.autoCategorize,
  matchManual: c.matchManual,
  notify: c.notify,
  isActive: c.isActive,
  eventCount: c.eventCount,
  lastEventAt: c.lastEventAt,
  lastError: c.lastError,
  createdAt: c.createdAt,
});

/** @param {string} baseUrl @param {string} provider @param {string} token */
export const webhookUrlFor = (baseUrl, provider, token) => `${baseUrl.replace(/\/+$/, "")}/api/bank-webhooks/${provider}/${token}`;

/** Vi dich phai la vi VND cua chinh nguoi dung @param {number} userId @param {any} data */
const assertWallets = async (userId, data) => {
  const ids = [data.walletId, ...(data.accountMap || []).map((/** @type {any} */ m) => m.walletId)].filter(Boolean).map(Number);
  if (!ids.length) return;
  /** @type {any[]} */
  const wallets = await Wallet.findAll({ where: { id: [...new Set(ids)], userId }, attributes: ["id", "name", "currency"], raw: true });
  for (const id of ids) {
    const w = wallets.find((x) => x.id === id);
    if (!w) throw badRequest("Ví không hợp lệ");
    if (String(w.currency || "VND").toUpperCase() !== "VND") throw badRequest(`Ví "${w.name}" không dùng VND — tài khoản ngân hàng trong nước luôn là VND`);
  }
};

/** @param {number} userId */
export const listConnections = async (userId) =>
  (await BankConnection.findAll({ where: { userId }, order: [["id", "ASC"]] })).map(serializeConnection);

/** @param {number} userId @param {any} data @param {{ baseUrl: string }} opts */
export const createConnection = async (userId, data, { baseUrl }) => {
  if ((await BankConnection.count({ where: { userId } })) >= MAX_CONNECTIONS_PER_USER) {
    throw badRequest(`Tối đa ${MAX_CONNECTIONS_PER_USER} kết nối ngân hàng`);
  }
  await assertWallets(userId, data);
  const token = newToken();
  const connection = await BankConnection.create({
    userId,
    provider: data.provider,
    name: data.name,
    tokenHash: hashToken(token),
    tokenHint: token.slice(-4),
    walletId: data.walletId ?? null,
    accountMap: data.accountMap ?? [],
    autoCategorize: data.autoCategorize ?? true,
    matchManual: data.matchManual ?? true,
    notify: data.notify ?? true,
  });
  return { connection: serializeConnection(connection), token, webhookUrl: webhookUrlFor(baseUrl, data.provider, token) };
};

/** @param {number} userId @param {number} id */
const ownConnection = async (userId, id) => {
  const connection = await BankConnection.findOne({ where: { id, userId } });
  if (!connection) throw notFoundError("Không tìm thấy kết nối");
  return connection;
};

/** @param {number} userId @param {number} id @param {any} data */
export const updateConnection = async (userId, id, data) => {
  const connection = await ownConnection(userId, id);
  await assertWallets(userId, data);
  const fields = ["name", "walletId", "accountMap", "autoCategorize", "matchManual", "notify", "isActive"];
  /** @type {Record<string, unknown>} */
  const patch = {};
  for (const f of fields) if (data[f] !== undefined) patch[f] = data[f];
  await connection.update(patch);
  return serializeConnection(connection);
};

/** Doi token (lo URL) -> URL cu het hieu luc ngay @param {number} userId @param {number} id @param {{ baseUrl: string }} opts */
export const rotateToken = async (userId, id, { baseUrl }) => {
  const connection = await ownConnection(userId, id);
  const token = newToken();
  await connection.update({ tokenHash: hashToken(token), tokenHint: token.slice(-4) });
  return { connection: serializeConnection(connection), token, webhookUrl: webhookUrlFor(baseUrl, connection.get("provider"), token) };
};

/** @param {number} userId @param {number} id */
export const deleteConnection = async (userId, id) => {
  const connection = await ownConnection(userId, id);
  await BankEvent.destroy({ where: { connectionId: connection.get("id") } });
  await connection.destroy();
  return { deleted: true };
};

/** @param {number} userId @param {number} id @param {{ limit?: number, status?: string }} [q] */
export const listEvents = async (userId, id, { limit = 50, status } = {}) => {
  await ownConnection(userId, id);
  const rows = await BankEvent.findAll({
    where: { connectionId: id, userId, ...(status ? { status } : {}) },
    order: [["id", "DESC"]],
    limit: Math.min(Math.max(limit, 1), 200),
  });
  return rows.map((/** @type {any} */ e) => {
    const r = e.toJSON();
    return { ...r, amount: Number(r.amount), balanceAfter: r.balanceAfter === null ? null : Number(r.balanceAfter) };
  });
};

/** Nhap lai su kien loi / bi bo qua (sau khi sua cau hinh vi) @param {number} userId @param {number} eventId */
export const retryEvent = async (userId, eventId) => {
  /** @type {any} */
  const event = await BankEvent.findOne({ where: { id: eventId, userId } });
  if (!event) throw notFoundError("Không tìm thấy giao dịch ngân hàng");
  if (!["failed", "ignored"].includes(event.status)) throw badRequest("Giao dịch này đã được ghi");
  const connection = await ownConnection(userId, event.connectionId);
  /** @type {NormalizedEvent} */
  const ev = {
    externalId: event.externalId,
    accountNumber: event.accountNumber,
    bankName: event.bankName,
    type: event.type,
    amount: Number(event.amount),
    description: event.description,
    reference: event.reference,
    balanceAfter: event.balanceAfter === null ? null : Number(event.balanceAfter),
    occurredDate: event.occurredDate,
    occurredTime: event.occurredTime,
  };
  return processEvent(connection, ev, event);
};
