/** Tien ich dung chung cho cac tool cua AI: kieu tham so (ngay, id), xu ly khoang ngay, lam tron, cat danh sach dai. */

import { z } from "zod";
import { formatDate, today, startOfMonth, addDays, isValidDateOnly } from "../../utils/date.js";

/** Ngay dang "YYYY-MM-DD" */
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Tham so ngay cua tool: dung dinh dang va ton tai that */
export const dateArg = z.string().regex(DATE_RE, "Ngày phải dạng YYYY-MM-DD").refine(isValidDateOnly, "Ngày không tồn tại");
/** Tham so id: so nguyen duong (nhan ca chuoi so) */
export const idArg = z.coerce.number().int().positive();

/** Hom nay "YYYY-MM-DD" (theo mui gio app) */
export const todayStr = () => formatDate(today());
/** Ngay dau thang nay */
export const monthStartStr = () => formatDate(startOfMonth());
/** Cong / tru `days` ngay vao "YYYY-MM-DD" */
export const shiftDate = (dateStr, days) => formatDate(addDays(new Date(`${dateStr}T00:00:00`), days));
/** So ngay trong khoang [from, to] TINH CA 2 DAU (khac utils/date.daysBetween) */
export const daysBetween = (from, to) =>
  Math.round((new Date(`${to}T00:00:00`) - new Date(`${from}T00:00:00`)) / 86_400_000) + 1;

/** Mac dinh: tu dau thang den hom nay. Dam bao from <= to. */
export const resolveRange = (fromDate, toDate) => {
  const to = toDate || todayStr();
  const from = fromDate || (toDate ? toDate.slice(0, 8) + "01" : monthStartStr());
  return from <= to ? { from, to } : { from: to, to: from };
};

/** Lam tron 2 chu so thap phan (so lieu gui AI) */
export const n = (v) => Math.round(Number(v || 0) * 100) / 100;
/** Phan tram, 1 chu so le; total = 0 -> 0 */
export const pct = (part, total) => (Number(total) ? Math.round((Number(part) / Number(total)) * 1000) / 10 : 0);

/** Cat ket qua tool de khong lam phinh prompt */
export const capList = (items, max) => ({
  items: items.slice(0, max),
  truncated: items.length > max ? items.length - max : 0,
});
