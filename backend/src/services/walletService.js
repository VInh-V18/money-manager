import { summarizeBalancesConverted, DEFAULT_BASE_CURRENCY } from "./currencyService.js";

export const BASE_CURRENCY = DEFAULT_BASE_CURRENCY;

/**
 * Tong hop so du khi KHONG co bang ty gia (chi cong cac vi cung tien te chinh).
 * Code moi nen dung summarizeUserBalances (currencyService) de quy doi ngoai te.
 */
export const summarizeBalances = (wallets, baseCurrency = BASE_CURRENCY) =>
  summarizeBalancesConverted(wallets, { baseCurrency, rates: new Map([[baseCurrency, 1]]) });
