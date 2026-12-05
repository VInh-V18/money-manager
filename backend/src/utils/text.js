// @ts-check
/**
 * Chuan hoa chuoi tieng Viet - dung chung cho so khop, phan loai, nhap sao ke, QR...
 * (truoc day moi module tu viet 1 ban, lech nhau o dau "đ", khoang trang, chu so).
 */

/** Bo dau, giu hoa/thuong: "Đổ Xăng" -> "Do Xang" @param {unknown} text */
export const stripDiacritics = (text) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");

/** Khong dau, chu thuong, gon khoang trang: "  Đổ  Xăng " -> "do xang" @param {unknown} text */
export const foldText = (text) => stripDiacritics(text).toLowerCase().replace(/\s+/g, " ").trim();

/** Chi giu chu + so, ky tu khac -> khoang trang: "GRAB*TRIP 01/12" -> "grab trip 01 12" @param {unknown} text */
export const toSearchKey = (text) => foldText(text).replace(/[^a-z0-9]+/g, " ").trim();

/** Chi giu chu (bo so, ky tu khac): "Tiền điện T11/2026" -> "tien dien t" @param {unknown} text */
export const toLetterKey = (text) =>
  foldText(text)
    .replace(/[0-9]+/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Tu chi thoi gian ("tien dien thang 11" ~ "tien dien thang 12") @param {string} key khoa da qua toLetterKey */
export const dropTimeWords = (key) =>
  key
    .replace(/\b(thang|ky|lan|ngay|nam|tuan)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Gom ve 1 dong truoc khi ghi log (chan chen dong log gia bang \\r \\n trong du lieu nguoi dung) @param {unknown} text */
export const singleLine = (text) => String(text ?? "").replace(/[\r\n\u2028\u2029]+/g, " ⏎ ");

/** HTML an toan (email, Telegram parse_mode=HTML, trang tinh) @param {unknown} text */
export const escapeHtml = (text) =>
  String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
