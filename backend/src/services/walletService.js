import { fromCents, toCents } from "../utils/money.js";

export const BASE_CURRENCY = "VND";

const currencyOf = (wallet) => String(wallet.currency || BASE_CURRENCY).toUpperCase();

/**
 * Tong hop so du cac vi theo loai tien.
 *  - totalBalance: chi cong cac vi dang hoat dong, khong excludeFromTotal, cung BASE_CURRENCY
 *    (truoc day cong lan USD voi VND -> con so vo nghia).
 *  - balancesByCurrency: { VND: 1500000, USD: 120.5 } cho tung loai tien.
 * Tinh bang cent de tranh sai so cong don so thuc.
 */
export const summarizeBalances = (wallets, baseCurrency = BASE_CURRENCY) => {
  const cents = new Map();
  for (const w of wallets) {
    // raw query tra ve 0/1 thay vi boolean
    if (w.isActive === false || w.isActive === 0 || w.excludeFromTotal) continue;
    const cur = currencyOf(w);
    cents.set(cur, (cents.get(cur) || 0) + toCents(w.balance));
  }
  const balancesByCurrency = Object.fromEntries(
    [...cents.entries()].map(([cur, c]) => [cur, fromCents(c)])
  );
  return {
    baseCurrency,
    totalBalance: balancesByCurrency[baseCurrency] ?? 0,
    balancesByCurrency,
  };
};
