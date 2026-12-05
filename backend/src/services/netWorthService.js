// @ts-check
/**
 * Tai san rong = so du vi + tai san khac + khoan nguoi khac no minh − khoan vay − khoan minh no.
 * Moi thu quy ve tien te chinh cua nguoi dung theo ty gia moi nhat (thieu ty gia -> liet ke "chua quy doi").
 * Lich su: 1 dong / thang (cap nhat moi lan xem + job hang ngay -> dong cuoi thang la gia tri chot).
 */
import { Op } from "sequelize";
import { Debt, NetWorthItem, NetWorthSnapshot, User, Wallet } from "../models/index.js";
import { ASSET_CATEGORIES, LIABILITY_CATEGORIES } from "../models/NetWorthItem.js";
import { badRequest, notFoundError } from "../utils/errors.js";
import { fromCents, toCents } from "../utils/money.js";
import { formatDate, today } from "../utils/date.js";
import { getRateTable, getUserBaseCurrency, rateBetween, SUPPORTED_CODES } from "./currencyService.js";

export const MAX_ITEMS = 100;
const HISTORY_MONTHS = 24;

/** @param {any} item */
const serializeItem = (item) => ({
  id: item.id,
  kind: item.kind,
  category: item.category,
  name: item.name,
  currency: item.currency,
  value: Number(item.value),
  note: item.note,
  isActive: item.isActive,
  valueUpdatedAt: item.valueUpdatedAt,
  createdAt: item.createdAt,
});

/**
 * Tinh tai san rong hien tai.
 * @param {number} userId
 */
export const computeNetWorth = async (userId) => {
  const [base, { rates, asOf }] = await Promise.all([getUserBaseCurrency(userId), getRateTable()]);
  /** @type {Set<string>} */
  const unconverted = new Set();
  /** quy doi ve cents tien te chinh @param {any} amount @param {string} currency */
  const toBase = (amount, currency) => {
    const rate = rateBetween(rates, currency || "VND", base);
    if (rate === null) {
      unconverted.add(String(currency).toUpperCase());
      return 0;
    }
    return Math.round(toCents(amount) * rate);
  };

  /** @type {any[]} */
  const wallets = await Wallet.findAll({ where: { userId, isActive: true }, attributes: ["id", "name", "balance", "currency", "excludeFromTotal"], raw: true });
  let walletCents = 0;
  for (const w of wallets) if (!w.excludeFromTotal) walletCents += toBase(w.balance, w.currency);

  /** @type {any[]} */
  const items = await NetWorthItem.findAll({ where: { userId, isActive: true }, raw: true });
  let assetCents = 0;
  let liabilityCents = 0;
  /** @type {Record<string, number>} */
  const byCategory = {};
  for (const it of items) {
    const v = toBase(it.value, it.currency);
    if (it.kind === "asset") assetCents += v;
    else liabilityCents += v;
    byCategory[it.category] = (byCategory[it.category] || 0) + v;
  }

  // khoan no theo doi trong muc No (tinh bang tien te chinh)
  /** @type {any[]} */
  const debts = await Debt.findAll({ where: { userId, status: { [Op.ne]: "paid" } }, attributes: ["type", "amount", "paidAmount"], raw: true });
  let receivableCents = 0;
  let payableCents = 0;
  for (const d of debts) {
    const left = Math.max(0, toCents(d.amount) - toCents(d.paidAmount || 0));
    if (d.type === "owed_to_me") receivableCents += left;
    else payableCents += left;
  }

  const net = walletCents + assetCents + receivableCents - liabilityCents - payableCents;
  return {
    currency: base,
    wallets: fromCents(walletCents),
    assets: fromCents(assetCents),
    receivables: fromCents(receivableCents),
    liabilities: fromCents(liabilityCents),
    payables: fromCents(payableCents),
    totalAssets: fromCents(walletCents + assetCents + receivableCents),
    totalLiabilities: fromCents(liabilityCents + payableCents),
    netWorth: fromCents(net),
    byCategory: Object.fromEntries(Object.entries(byCategory).map(([k, v]) => [k, fromCents(v)])),
    unconverted: [...unconverted],
    ratesAsOf: asOf,
  };
};

/** Ghi / cap nhat dong cua thang hien tai @param {number} userId @param {Awaited<ReturnType<typeof computeNetWorth>>} [value] */
export const saveSnapshot = async (userId, value) => {
  const v = value || (await computeNetWorth(userId));
  const month = `${formatDate(today()).slice(0, 7)}-01`;
  const fields = {
    currency: v.currency,
    wallets: v.wallets,
    assets: v.assets,
    receivables: v.receivables,
    liabilities: v.liabilities,
    payables: v.payables,
    netWorth: v.netWorth,
  };
  const [row, created] = await NetWorthSnapshot.findOrCreate({ where: { userId, month }, defaults: { userId, month, ...fields } });
  if (!created) await row.update(fields);
  return row;
};

/** Trang Tai san rong: hien tai + muc + lich su 24 thang @param {number} userId */
export const getNetWorthOverview = async (userId) => {
  const current = await computeNetWorth(userId);
  await saveSnapshot(userId, current);
  /** @type {any[]} */
  const history = await NetWorthSnapshot.findAll({ where: { userId }, order: [["month", "DESC"]], limit: HISTORY_MONTHS, raw: true });
  const items = await NetWorthItem.findAll({ where: { userId }, order: [["kind", "ASC"], ["isActive", "DESC"], ["value", "DESC"]] });
  return {
    current,
    items: items.map(serializeItem),
    // lich su theo tien te chinh hien tai: thang ghi bang tien te khac (truoc khi doi) bi bo qua
    history: history
      .filter((h) => h.currency === current.currency)
      .reverse()
      .map((h) => ({
        month: String(h.month).slice(0, 7),
        netWorth: Number(h.netWorth),
        totalAssets: Number(h.wallets) + Number(h.assets) + Number(h.receivables),
        totalLiabilities: Number(h.liabilities) + Number(h.payables),
      })),
  };
};

/** @param {{ kind: string, category?: string, currency?: string }} data */
const assertCategory = (data) => {
  const allowed = data.kind === "asset" ? ASSET_CATEGORIES : LIABILITY_CATEGORIES;
  if (data.category && !allowed.includes(data.category)) throw badRequest("Nhóm không khớp loại tài sản / khoản vay");
  if (data.currency && !SUPPORTED_CODES.has(String(data.currency).toUpperCase())) throw badRequest("Loại tiền không hỗ trợ");
};

/** @param {number} userId @param {any} data */
export const createItem = async (userId, data) => {
  if ((await NetWorthItem.count({ where: { userId } })) >= MAX_ITEMS) throw badRequest(`Tối đa ${MAX_ITEMS} mục`);
  assertCategory(data);
  const item = await NetWorthItem.create({
    userId,
    kind: data.kind,
    category: data.category || (data.kind === "asset" ? "other_asset" : "other_liability"),
    name: data.name,
    currency: String(data.currency || (await getUserBaseCurrency(userId))).toUpperCase(),
    value: data.value,
    note: data.note ?? null,
    valueUpdatedAt: new Date(),
  });
  await saveSnapshot(userId);
  return serializeItem(item);
};

/** @param {number} userId @param {number} id @param {any} data */
export const updateItem = async (userId, id, data) => {
  /** @type {any} */
  const item = await NetWorthItem.findOne({ where: { id, userId } });
  if (!item) throw notFoundError("Không tìm thấy mục");
  assertCategory({ kind: item.kind, category: data.category, currency: data.currency });
  /** @type {Record<string, unknown>} */
  const patch = {};
  for (const f of ["category", "name", "note", "isActive"]) if (data[f] !== undefined) patch[f] = data[f];
  if (data.currency !== undefined) patch.currency = String(data.currency).toUpperCase();
  if (data.value !== undefined) {
    patch.value = data.value;
    patch.valueUpdatedAt = new Date();
  }
  await item.update(patch);
  await saveSnapshot(userId);
  return serializeItem(item);
};

/** @param {number} userId @param {number} id */
export const deleteItem = async (userId, id) => {
  const deleted = await NetWorthItem.destroy({ where: { id, userId } });
  if (!deleted) throw notFoundError("Không tìm thấy mục");
  await saveSnapshot(userId);
  return { deleted: true };
};

/** Job hang ngay: chot gia tri thang cho moi nguoi dung co vi / tai san */
export const snapshotAllUsers = async () => {
  /** @type {any[]} */
  const users = await User.findAll({ where: { deletionScheduledAt: null }, attributes: ["id"], raw: true });
  let saved = 0;
  for (const u of users) {
    const [walletCount, itemCount] = await Promise.all([Wallet.count({ where: { userId: u.id } }), NetWorthItem.count({ where: { userId: u.id } })]);
    if (!walletCount && !itemCount) continue;
    await saveSnapshot(u.id);
    saved += 1;
  }
  return { users: users.length, saved };
};
