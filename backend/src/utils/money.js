// @ts-check
/**
 * Tien te: moi phep tinh deu quy ve so nguyen "cent" (1/100 don vi) de tranh
 * sai so dau phay dong cua JS (vd 0.1 + 0.2 = 0.30000000000000004).
 *
 * Cot DB la DECIMAL(18,2). Number.MAX_SAFE_INTEGER ~ 9.007e15 cent
 * => an toan cho so tien toi ~90 nghin ty, du cho app ca nhan. MAX_AMOUNT
 * gioi han dau vao thap hon nhieu de khong bao gio cham nguong nay.
 */

export const MAX_AMOUNT = 999_999_999_999; // ~1 nghin ty / giao dich

/** Gia tri tien dau vao: so, chuoi so (DECIMAL tu MySQL tra ve chuoi), null/undefined = 0 */
/** @typedef {number | string | null | undefined} MoneyInput */

/** @param {MoneyInput} value @returns {number} */
export const toCents = (value) => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) throw new TypeError(`Số tiền không hợp lệ: ${value}`);
  // 1.005 * 100 = 100.49999999999999 -> Math.round ra 100 (sai).
  // Chuan hoa ve 15 chu so co nghia truoc khi lam tron (half away from zero).
  const scaled = Number((Math.abs(n) * 100).toPrecision(15));
  return Math.sign(n) * Math.round(scaled) || 0;
};

/** Cent -> don vi tien (100 -> 1) @param {number} cents @returns {number} */
export const fromCents = (cents) => cents / 100;

/** Lam tron ve 2 chu so thap phan, tra ve Number @param {MoneyInput} value */
export const roundMoney = (value) => fromCents(toCents(value));

/** Cong nhieu so tien (cong bang cent nen khong lech) @param {...MoneyInput} values */
export const addMoney = (...values) => {
  let cents = 0;
  for (const value of values) cents += toCents(value);
  return fromCents(cents);
};

/** a - b (tinh bang cent) @param {MoneyInput} a @param {MoneyInput} b */
export const subMoney = (a, b) => fromCents(toCents(a) - toCents(b));

/** Nhan don gia x so luong (vd luong gio x so gio), lam tron ve cent @param {MoneyInput} unitPrice @param {number | string} quantity */
export const mulMoney = (unitPrice, quantity) =>
  fromCents(Math.round(toCents(unitPrice) * Number(quantity)));

/** So sanh: -1 neu a < b, 0 neu bang, 1 neu a > b @param {MoneyInput} a @param {MoneyInput} b */
export const compareMoney = (a, b) => Math.sign(toCents(a) - toCents(b));

/** So tien hop le de luu: duong, khong vuot MAX_AMOUNT, toi da 2 chu so thap phan @param {unknown} value */
export const isValidMoneyAmount = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_AMOUNT) return false;
  // toi da 2 chu so thap phan
  return Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
};

/**
 * Hien thi so tien cho thong bao/email: VND -> "1.500.000đ", ngoai te -> "$12.50".
 * Ma tien te la -> "12,5 XYZ" (khong nem loi).
 */
/** @param {MoneyInput} value @param {string | null} [currency] */
export const formatMoney = (value, currency = "VND") => {
  const amount = Number(value) || 0;
  const cur = String(currency || "VND").toUpperCase();
  if (cur === "VND") return `${new Intl.NumberFormat("vi-VN").format(Math.round(amount))}đ`;
  try {
    return new Intl.NumberFormat("vi-VN", { style: "currency", currency: cur }).format(amount);
  } catch {
    return `${new Intl.NumberFormat("vi-VN").format(amount)} ${cur}`;
  }
};
