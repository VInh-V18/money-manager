import api from "@/lib/axios";

export interface CurrencyInfo {
  code: string;
  name: string;
  decimals: number;
  /** 1 don vi tien nay = ? tien te chinh (null = chua co ty gia) */
  rateToBase: number | null;
}

export interface CurrencyList {
  baseCurrency: string;
  ratesAsOf: string | null;
  items: CurrencyInfo[];
}

let cache: { at: number; data: CurrencyList } | null = null;

export const currencyService = {
  list: async (force = false): Promise<CurrencyList> => {
    if (!force && cache && Date.now() - cache.at < 5 * 60 * 1000) return cache.data;
    const data = (await api.get("/currencies")).data.data as CurrencyList;
    cache = { at: Date.now(), data };
    return data;
  },

  setBase: async (baseCurrency: string) => {
    const r = await api.put("/currencies/base", { baseCurrency });
    cache = null;
    return { ...(r.data.data as { baseCurrency: string; converted: number; missing: number }), message: r.data.message as string };
  },

  /** Ty gia from -> to tu bang (ca hai quy ve tien te chinh) */
  rate: (list: CurrencyList, from: string, to: string): number | null => {
    if (from === to) return 1;
    const a = list.items.find((c) => c.code === from)?.rateToBase;
    const b = list.items.find((c) => c.code === to)?.rateToBase;
    return a && b ? a / b : null;
  },
};
