/**
 * Goi API /api/currencies: tien te, ty gia, doi tien te chinh (+ thao tac ty gia cua admin).
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";

/** 1 loai tien ho tro (decimals = so chu so thap phan) */
export interface CurrencyInfo {
  code: string;
  name: string;
  decimals: number;
  /** 1 don vi tien nay = ? tien te chinh (null = chua co ty gia) */
  rateToBase: number | null;
}

/** Danh sach loai tien + tien te chinh cua nguoi dung + thoi diem ty gia */
export interface CurrencyList {
  baseCurrency: string;
  ratesAsOf: string | null;
  items: CurrencyInfo[];
}

// Cache trong bo nho: danh sach it doi, tranh goi lai moi lan mo form
let cache: { at: number; data: CurrencyList } | null = null;

export const currencyService = {
  // GET /api/currencies: Tien te ho tro + ty gia
  list: async (force = false): Promise<CurrencyList> => {
    if (!force && cache && Date.now() - cache.at < 5 * 60 * 1000) return cache.data;
    const data = (await api.get("/currencies")).data.data as CurrencyList;
    cache = { at: Date.now(), data };
    return data;
  },

  // PUT /api/currencies/base: Doi tien te chinh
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
