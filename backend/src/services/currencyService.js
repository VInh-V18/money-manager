/**
 * Da tien te: danh sach tien te, bang ty gia theo ngay (goc USD), quy doi so tien ve tien te chinh cua nguoi dung,
 * tong so du nhieu loai tien, doi tien te chinh (quy doi lai moi giao dich), cap nhat ty gia tu API.
 */

import { Op } from "sequelize";
import { invalidateAllReports, invalidateUserReports } from "./reportCache.js";
import env from "../config/env.js";
import { ExchangeRate, Transaction, User, Wallet, sequelize } from "../models/index.js";
import { formatDate, today } from "../utils/date.js";
import { fromCents, toCents } from "../utils/money.js";
import { logger } from "../utils/logger.js";
import { toBool } from "../utils/flags.js";

/** Tien te ho tro (ma ISO 4217). decimals: so chu so le khi hien thi/nhap. */
export const SUPPORTED_CURRENCIES = [
  { code: "VND", name: "Việt Nam Đồng", decimals: 0 },
  { code: "USD", name: "Đô la Mỹ", decimals: 2 },
  { code: "EUR", name: "Euro", decimals: 2 },
  { code: "JPY", name: "Yên Nhật", decimals: 0 },
  { code: "KRW", name: "Won Hàn Quốc", decimals: 0 },
  { code: "CNY", name: "Nhân dân tệ", decimals: 2 },
  { code: "GBP", name: "Bảng Anh", decimals: 2 },
  { code: "AUD", name: "Đô la Úc", decimals: 2 },
  { code: "CAD", name: "Đô la Canada", decimals: 2 },
  { code: "SGD", name: "Đô la Singapore", decimals: 2 },
  { code: "THB", name: "Baht Thái", decimals: 2 },
  { code: "HKD", name: "Đô la Hồng Kông", decimals: 2 },
  { code: "TWD", name: "Đài tệ", decimals: 2 },
  { code: "CHF", name: "Franc Thụy Sĩ", decimals: 2 },
  { code: "MYR", name: "Ringgit Malaysia", decimals: 2 },
];
export const SUPPORTED_CODES = new Set(SUPPORTED_CURRENCIES.map((c) => c.code));
export const DEFAULT_BASE_CURRENCY = "VND";

/** Ma tien te chuan hoa: chu hoa, bo khoang trang; rong thi la VND */
const normalize = (code) => String(code || DEFAULT_BASE_CURRENCY).trim().toUpperCase();

/** So chu so le cua tien te (VND/JPY/KRW = 0) */
export const currencyDecimals = (code) => SUPPORTED_CURRENCIES.find((c) => c.code === normalize(code))?.decimals ?? 2;

// ---------------------------------------------------------------- bang ty gia
// Cache theo ngay tra cuu (bang nho, it doi): tranh 1 truy van / giao dich.
const CACHE_TTL_MS = 10 * 60 * 1000;
const tableCache = new Map();

/** Xoa cache bang ty gia (sau khi luu ty gia moi) */
export const invalidateRateCache = () => tableCache.clear();

/**
 * Bang ty gia (quote -> so don vi doi 1 USD) hieu luc tai ngay `date`:
 * moi tien te lay ban ghi moi nhat co rateDate <= date. USD luon = 1.
 * @returns {Promise<{ rates: Map<string, number>, asOf: string|null }>}
 */
export const getRateTable = async (date = formatDate(today()), { transaction } = {}) => {
  const key = String(date);
  const hit = tableCache.get(key);
  if (hit && hit.expires > Date.now() && !transaction) return hit.value;

  const [rows] = await sequelize.query(
    `SELECT r.quote, r.rate, r.rateDate
       FROM exchange_rates r
       JOIN (SELECT quote, MAX(rateDate) AS d FROM exchange_rates WHERE rateDate <= :date GROUP BY quote) last
         ON last.quote = r.quote AND last.d = r.rateDate`,
    { replacements: { date: key }, transaction }
  );
  const rates = new Map([["USD", 1]]);
  let asOf = null;
  for (const row of rows) {
    rates.set(row.quote, Number(row.rate));
    if (!asOf || row.rateDate > asOf) asOf = row.rateDate;
  }
  const value = { rates, asOf };
  if (!transaction) tableCache.set(key, { value, expires: Date.now() + CACHE_TTL_MS });
  return value;
};

/** Ty gia from -> to (1 from = ? to) theo bang `rates`; null neu thieu ty gia */
export const rateBetween = (rates, from, to) => {
  const a = normalize(from);
  const b = normalize(to);
  if (a === b) return 1;
  const ra = rates.get(a);
  const rb = rates.get(b);
  if (!ra || !rb) return null;
  return rb / ra;
};

/** Quy doi so tien (lam tron ve cent); null neu thieu ty gia */
export const convertWithRates = (rates, amount, from, to) => {
  const rate = rateBetween(rates, from, to);
  if (rate === null) return null;
  return { amount: fromCents(Math.round(toCents(amount) * rate)), rate };
};

/** Ty gia doi 1 don vi `from` sang `to` tai ngay `date` (null neu thieu ty gia) */
export const getConversionRate = async (from, to, date, options) =>
  rateBetween((await getRateTable(date, options)).rates, from, to);

/** Tien te chinh cua nguoi dung (mac dinh VND) */
export const getUserBaseCurrency = async (userId, { transaction } = {}) => {
  const user = await User.findByPk(userId, { attributes: ["baseCurrency"], transaction });
  return normalize(user?.baseCurrency);
};

/**
 * So tien quy doi ve tien te chinh cua user cho 1 giao dich.
 * Cung tien te -> giu nguyen (ty gia 1, khong can bang ty gia).
 * @returns {Promise<{ baseAmount: number|null, fxRate: number|null, baseCurrency: string }>}
 */
export const computeBaseAmount = async ({ userId, walletCurrency, amount, date, baseCurrency, transaction }) => {
  const base = baseCurrency ? normalize(baseCurrency) : await getUserBaseCurrency(userId, { transaction });
  const from = normalize(walletCurrency);
  if (from === base) return { baseAmount: Number(amount), fxRate: 1, baseCurrency: base };
  const { rates } = await getRateTable(date || formatDate(today()), { transaction });
  const converted = convertWithRates(rates, amount, from, base);
  return converted
    ? { baseAmount: converted.amount, fxRate: converted.rate, baseCurrency: base }
    : { baseAmount: null, fxRate: null, baseCurrency: base };
};

// ---------------------------------------------------------------- tong so du
/**
 * Tong hop so du cac vi (dang hoat dong, khong excludeFromTotal):
 *  - balancesByCurrency: theo tung loai tien (so goc)
 *  - totalBalance: quy doi het ve baseCurrency bang ty gia moi nhat
 *  - unconverted: loai tien chua co ty gia (khong cong vao tong)
 */
export const summarizeBalancesConverted = (wallets, { baseCurrency = DEFAULT_BASE_CURRENCY, rates = new Map([["USD", 1]]) } = {}) => {
  const base = normalize(baseCurrency);
  const cents = new Map();
  for (const w of wallets) {
    if (!toBool(w.isActive, true) || toBool(w.excludeFromTotal)) continue;
    const cur = normalize(w.currency);
    cents.set(cur, (cents.get(cur) || 0) + toCents(w.balance));
  }
  const balancesByCurrency = {};
  const unconverted = [];
  let totalCents = 0;
  for (const [cur, c] of cents.entries()) {
    balancesByCurrency[cur] = fromCents(c);
    const rate = rateBetween(rates, cur, base);
    if (rate === null) unconverted.push(cur);
    else totalCents += Math.round(c * rate);
  }
  return { baseCurrency: base, totalBalance: fromCents(totalCents), balancesByCurrency, unconverted };
};

/** Ban day du: tu doc tien te chinh + ty gia moi nhat */
export const summarizeUserBalances = async (userId, wallets) => {
  const [baseCurrency, { rates, asOf }] = await Promise.all([getUserBaseCurrency(userId), getRateTable()]);
  return { ...summarizeBalancesConverted(wallets, { baseCurrency, rates }), ratesAsOf: asOf };
};

// ---------------------------------------------------------------- cap nhat ty gia
/** Luu ty gia ngay `date` (upsert). rates: { EUR: 0.92, VND: 25400, ... } tinh theo 1 USD */
export const saveRates = async (rates, { date = formatDate(today()), source = "api" } = {}) => {
  let saved = 0;
  for (const [quoteRaw, value] of Object.entries(rates)) {
    const quote = normalize(quoteRaw);
    const rate = Number(value);
    if (!SUPPORTED_CODES.has(quote) || quote === "USD" || !(rate > 0) || !Number.isFinite(rate)) continue;
    const [row, created] = await ExchangeRate.findOrCreate({
      where: { quote, rateDate: date },
      defaults: { quote, rate, rateDate: date, source },
    });
    if (!created) await row.update({ rate, source });
    saved += 1;
  }
  invalidateRateCache();
  return saved;
};

/**
 * Lay ty gia moi tu API cong khai (mac dinh open.er-api.com, khong can key).
 * FX_API_URL tra ve JSON dang { rates: { VND: ..., EUR: ... } } theo goc USD.
 */
export const fetchLatestRates = async ({ fetchImpl = globalThis.fetch } = {}) => {
  const url = env.FX_API_URL;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`FX API trả về HTTP ${res.status}`);
  const body = await res.json();
  if (!body?.rates || typeof body.rates !== "object") throw new Error("FX API trả về dữ liệu không hợp lệ");
  const base = normalize(body.base_code || body.base || "USD");
  let rates = body.rates;
  if (base !== "USD") {
    // doi goc ve USD
    const usd = Number(rates.USD);
    if (!(usd > 0)) throw new Error(`FX API dùng gốc ${base} nhưng thiếu tỷ giá USD`);
    rates = Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, Number(v) / usd]));
  }
  const saved = await saveRates(rates, { source: new URL(url).hostname });
  return { saved, base: "USD" };
};

/**
 * Quy doi bu cho giao dich con baseAmount NULL (vi ngoai te tao khi chua co ty gia).
 * Dung ty gia hieu luc tai ngay giao dich (hoac ty gia som nhat neu giao dich cu hon du lieu ty gia).
 */
export const backfillBaseAmounts = async ({ userId = null, batchSize = 500 } = {}) => {
  let updated = 0;
  let lastId = 0;
  const earliest = await ExchangeRate.min("rateDate");
  for (;;) {
    const rows = await Transaction.findAll({
      where: { baseAmount: null, id: { [Op.gt]: lastId }, ...(userId ? { userId } : {}) },
      attributes: ["id", "userId", "walletId", "amount", "transactionDate"],
      include: [{ model: Wallet, attributes: ["currency"], paranoid: false }],
      order: [["id", "ASC"]],
      limit: batchSize,
      paranoid: false,
    });
    if (!rows.length) break;
    lastId = rows[rows.length - 1].id;
    const baseByUser = new Map();
    for (const tx of rows) {
      if (!baseByUser.has(tx.userId)) baseByUser.set(tx.userId, await getUserBaseCurrency(tx.userId));
      const date = earliest && tx.transactionDate < earliest ? earliest : tx.transactionDate;
      const { baseAmount, fxRate } = await computeBaseAmount({
        walletCurrency: tx.Wallet?.currency,
        amount: tx.amount,
        date,
        baseCurrency: baseByUser.get(tx.userId),
      });
      if (baseAmount === null) continue;
      await Transaction.update({ baseAmount, fxRate }, { where: { id: tx.id }, paranoid: false, hooks: false });
      updated += 1;
    }
  }
  if (updated) {
    logger.info(`[FX] Đã quy đổi bù ${updated} giao dịch`);
    // cap nhat khong qua hook -> bo cache bao cao (cua 1 nguoi hoac toan bo)
    await (userId ? invalidateUserReports([userId]) : invalidateAllReports());
  }
  return updated;
};

/** Doi tien te chinh: quy doi lai TOAN BO giao dich cua user (ty gia tai ngay giao dich) */
export const changeBaseCurrency = async (userId, newBase) => {
  const base = normalize(newBase);
  if (!SUPPORTED_CODES.has(base)) throw new Error(`Không hỗ trợ tiền tệ ${base}`);
  await User.update({ baseCurrency: base }, { where: { id: userId } });
  await Transaction.update({ baseAmount: null, fxRate: null }, { where: { userId }, paranoid: false, hooks: false });
  // cung tien te -> khong can ty gia
  await sequelize.query(
    `UPDATE transactions t JOIN wallets w ON w.id = t.walletId
        SET t.baseAmount = t.amount, t.fxRate = 1
      WHERE t.userId = :userId AND UPPER(COALESCE(w.currency, 'VND')) = :base`,
    { replacements: { userId, base } }
  );
  const converted = await backfillBaseAmounts({ userId });
  const missing = await Transaction.count({ where: { userId, baseAmount: null }, paranoid: false });
  // bo cache SAU khi quy doi xong: bo truoc thi request song song co the cache so lieu dang do
  await invalidateUserReports([userId]);
  return { baseCurrency: base, converted, missing };
};

// ---------------------------------------------------------------- hooks an toan
// Moi duong ghi giao dich (ke ca khoi phuc backup) deu co baseAmount: neu code goi
// khong tu tinh thi hook tinh truoc khi luu.
const fillBaseAmount = async (tx, options) => {
  const changed = tx.isNewRecord || tx.changed("amount") || tx.changed("walletId") || tx.changed("transactionDate");
  if (!changed) return;
  if (!tx.isNewRecord && tx.changed("baseAmount")) return; // code goi da tinh
  if (tx.isNewRecord && tx.baseAmount !== null && tx.baseAmount !== undefined) return;
  const wallet = await Wallet.findByPk(tx.walletId, { attributes: ["currency"], paranoid: false, transaction: options.transaction });
  const { baseAmount, fxRate } = await computeBaseAmount({
    userId: tx.userId,
    walletCurrency: wallet?.currency,
    amount: tx.amount,
    date: tx.transactionDate,
    transaction: options.transaction,
  });
  tx.baseAmount = baseAmount;
  tx.fxRate = fxRate;
};
Transaction.addHook("beforeCreate", "fillBaseAmount", fillBaseAmount);
Transaction.addHook("beforeUpdate", "fillBaseAmount", fillBaseAmount);
Transaction.addHook("beforeBulkCreate", "fillBaseAmount", async (instances, options) => {
  for (const tx of instances) await fillBaseAmount(tx, options);
});
