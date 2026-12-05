// @ts-check
/**
 * Cac ham xu ly ngay khong phu thuoc thu vien -> nhe va de doc
 */

/** Ngay dang "YYYY-MM-DD", Date hoac timestamp */
/** @typedef {string | number | Date} DateInput */

/** "YYYY-MM-DD" -> Date luc 00:00 gio dia phuong (new Date("YYYY-MM-DD") la UTC -> lech ngay) @param {unknown} value @returns {Date} */
export const parseDateOnly = (value) => {
  if (value instanceof Date) return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  if (!m) return new Date(NaN);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
};

/** @param {unknown} value @returns {value is string} */
export const isValidDateOnly = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = parseDateOnly(value);
  return !Number.isNaN(d.getTime()) && formatDate(d) === value;
};

/** Hom nay luc 00:00 theo mui gio app (APP_TIMEZONE) */
export const today = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

/** Date -> "YYYY-MM-DD" theo gio dia phuong @param {DateInput} d */
export const formatDate = (d) => {
  const date = new Date(d);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

/** Cong/tru so ngay (days am = lui ve qua khu) @param {DateInput} d @param {number} days */
export const addDays = (d, days) => {
  const date = new Date(d);
  date.setDate(date.getDate() + days);
  return date;
};

/** Ngay dau thang luc 00:00 @param {DateInput} [d] */
export const startOfMonth = (d = new Date()) => {
  const date = new Date(d);
  return new Date(date.getFullYear(), date.getMonth(), 1);
};

/** Thoi diem cuoi cung cua thang (23:59:59.999 ngay cuoi thang) @param {DateInput} [d] */
export const endOfMonth = (d = new Date()) => {
  const date = new Date(d);
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999);
};

/** Thu 2 dau tuan luc 00:00 (tuan Viet Nam bat dau tu thu 2) @param {DateInput} [d] */
export const startOfWeek = (d = new Date()) => {
  const date = new Date(d);
  const day = date.getDay(); // 0 = CN
  const diff = day === 0 ? -6 : 1 - day; // tuan bat dau thu 2
  date.setDate(date.getDate() + diff);
  date.setHours(0, 0, 0, 0);
  return date;
};

/** Ngay 1/1 cua nam @param {DateInput} [d] */
export const startOfYear = (d = new Date()) => {
  const date = new Date(d);
  return new Date(date.getFullYear(), 0, 1);
};

/** So ngay cua thang (ngay 0 cua thang sau = ngay cuoi thang nay) @param {number} year @param {number} monthIndex */
const daysInMonth = (year, monthIndex) => new Date(year, monthIndex + 1, 0).getDate();

/** "YYYY-MM-DD" hoac Date -> {y, m (0-11), d} theo lich, khong lech mui gio @param {DateInput} value */
const toDateParts = (value) => {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    const [y, m, d] = value.slice(0, 10).split("-").map(Number);
    return { y, m: m - 1, d };
  }
  const date = new Date(value);
  return { y: date.getFullYear(), m: date.getMonth(), d: date.getDate() };
};

/**
 * Tinh ngay den han tiep theo dua tren chu ky cua FixedExpense.
 *
 * Voi monthly/yearly: giu "ngay neo" (anchorDay, mac dinh = ngay cua fromDate)
 * va kep ve ngay cuoi thang neu thang dich ngan hon:
 *   31/01 -> 28/02 -> 31/03 (khi anchorDay = 31)
 * Truoc day dung Date.setMonth nen 31/01 + 1 thang = 03/03 va lech vinh vien.
 * @param {DateInput} fromDate
 * @param {"daily" | "weekly" | "monthly" | "yearly" | "custom" | string} frequency
 * @param {number | string | null} [customIntervalDays]
 * @param {number | string | null} [anchorDay]
 * @returns {Date}
 */
export const computeNextDueDate = (
  fromDate,
  frequency,
  customIntervalDays = null,
  anchorDay = null
) => {
  const { y, m, d } = toDateParts(fromDate);
  const base = new Date(y, m, d);
  const anchor = Number(anchorDay) || d;
  /** Cong `months` thang, giu ngay neo nhung kep ve ngay cuoi thang dich (31 -> 28/29/30) @param {number} months */
  const shiftMonths = (months) => {
    const total = m + months;
    const ty = y + Math.floor(total / 12);
    const tm = ((total % 12) + 12) % 12;
    return new Date(ty, tm, Math.min(anchor, daysInMonth(ty, tm)));
  };
  switch (frequency) {
    case "daily":
      return addDays(base, 1);
    case "weekly":
      return addDays(base, 7);
    case "yearly":
      return shiftMonths(12);
    case "custom":
      return addDays(base, Number(customIntervalDays) || 30);
    case "monthly":
    default:
      return shiftMonths(1);
  }
};

/**
 * So ngay lich tu `from` den `to` (to - from), ca hai deu la ngay (YYYY-MM-DD hoac Date).
 * Khong dung new Date("YYYY-MM-DD") (UTC) -> khong lech 1 ngay o mui gio am / khi doi gio.
 * @param {DateInput} from
 * @param {DateInput} to
 * @returns {number | null}
 */
export const daysBetween = (from, to) => {
  const a = parseDateOnly(from);
  const b = parseDateOnly(to);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
};
