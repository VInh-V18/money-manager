/** Tien ich hien thi dung chung: gop class CSS, dinh dang tien / ngay / thoi gian tuong doi, doi ngay <-> chuoi. */

import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Gop class Tailwind: bo class falsy va giai quyet class xung dot (vd "p-2 p-4" -> "p-4") */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Tien te mac dinh khi khong truyen (= tien te chinh cua nguoi dung). Tong so du,
 * bao cao, ngan sach deu tinh theo tien te chinh; so du/giao dich cua tung vi
 * truyen currency cua vi.
 */
let defaultCurrency = "VND";
/** Doi tien te mac dinh (goi khi biet tien te chinh cua nguoi dung) */
export const setDefaultCurrency = (currency?: string | null) => {
  defaultCurrency = (currency || "VND").toUpperCase();
};

/** So tien -> chuoi hien thi: VND "1.250.000 d", ngoai te theo chuan Intl ("12,50 US$") */
export function formatCurrency(
  amount: number | string | null | undefined,
  currency: string | null | undefined = defaultCurrency
): string {
  const n = Number(amount || 0);
  if (!currency || currency.toUpperCase() === "VND") {
    return new Intl.NumberFormat("vi-VN").format(Math.round(n)) + " ₫";
  }
  try {
    return new Intl.NumberFormat("vi-VN", { style: "currency", currency: currency.toUpperCase() }).format(n);
  } catch {
    // ma tien te la -> Intl nem RangeError, khong de vo ca trang
    return `${new Intl.NumberFormat("vi-VN").format(n)} ${currency}`;
  }
}

/**
 * Chuoi ngay thuan "YYYY-MM-DD" phai doc theo gio dia phuong:
 * new Date("2026-12-04") la 00:00 UTC -> o mui gio am hien thanh 03/12.
 */
function toLocalDate(d: string | Date): Date {
  if (d instanceof Date) return d;
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? parseISODate(d) : new Date(d);
}

/** 1 chu so thap phan kieu Viet Nam, bo ",0": 1.5 -> "1,5", 2.0 -> "2" */
const oneDecimal = (n: number) => n.toFixed(1).replace(/\.0$/, "").replace(".", ",");

/**
 * So tien rut gon cho truc bieu do / o nho: 950 | 15k | 1,5tr | 2 tỷ (giu dau am).
 * Dung chung cho moi bieu do de cung 1 cach hien thi.
 */
export function formatCompact(amount: number | string | null | undefined): string {
  const n = Number(amount || 0);
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}${oneDecimal(abs / 1_000_000_000)} tỷ`;
  if (abs >= 1_000_000) return `${sign}${oneDecimal(abs / 1_000_000)}tr`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}k`;
  return `${sign}${Math.round(abs)}`;
}

/** Format ngày dd/MM/yyyy */
export function formatDate(d: string | Date | null | undefined): string {
  if (!d) return "";
  const date = toLocalDate(d);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("vi-VN");
}

/** Format ngày + giờ */
export function formatDateTime(d: string | Date | null | undefined): string {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Định dạng "hôm nay / hôm qua / 3 ngày trước" */
export function formatRelative(d: string | Date | null | undefined): string {
  if (!d) return "";
  const date = toLocalDate(d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(date);
  target.setHours(0, 0, 0, 0);
  const diff = Math.floor((today.getTime() - target.getTime()) / (1000 * 60 * 60 * 24));
  if (diff === 0) return "Hôm nay";
  if (diff === 1) return "Hôm qua";
  if (diff > 1 && diff < 7) return `${diff} ngày trước`;
  return formatDate(d);
}

/** Convert "2026-05-10" -> Date local */
export function parseISODate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Convert Date -> "YYYY-MM-DD" */
export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** So chu so thap phan nen dung cho 1 loai tien (VND, JPY, KRW... khong co xu) */
export const currencyDecimals = (currency?: string | null) =>
  !currency || ["VND", "JPY", "KRW", "IDR"].includes(currency.toUpperCase()) ? 0 : 2;
