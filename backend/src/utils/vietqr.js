// @ts-check
import { stripDiacritics } from "./text.js";
/**
 * VietQR (chuan EMVCo QR cua NAPAS) - tao noi dung ma QR chuyen khoan nhanh 24/7 ma moi ung dung
 * ngan hang Viet Nam quet duoc. Khong goi dich vu ngoai: tu dung chuoi TLV + CRC16.
 *
 *   00 phien ban | 01 tinh(11)/dong(12) | 38 { 00 A000000727 | 01 { 00 BIN | 01 so TK } | 02 QRIBFTTA }
 *   53 704 (VND) | 54 so tien | 58 VN | 62 { 08 noi dung } | 63 CRC16-CCITT
 */

/** Ngan hang thuong dung: ma BIN NAPAS (6 so) */
export const VIETQR_BANKS = [
  { bin: "970436", code: "VCB", name: "Vietcombank" },
  { bin: "970415", code: "CTG", name: "VietinBank" },
  { bin: "970418", code: "BIDV", name: "BIDV" },
  { bin: "970405", code: "VBA", name: "Agribank" },
  { bin: "970407", code: "TCB", name: "Techcombank" },
  { bin: "970422", code: "MB", name: "MB Bank" },
  { bin: "970416", code: "ACB", name: "ACB" },
  { bin: "970432", code: "VPB", name: "VPBank" },
  { bin: "970423", code: "TPB", name: "TPBank" },
  { bin: "970403", code: "STB", name: "Sacombank" },
  { bin: "970441", code: "VIB", name: "VIB" },
  { bin: "970443", code: "SHB", name: "SHB" },
  { bin: "970437", code: "HDB", name: "HDBank" },
  { bin: "970448", code: "OCB", name: "OCB" },
  { bin: "970426", code: "MSB", name: "MSB" },
  { bin: "970440", code: "SEAB", name: "SeABank" },
  { bin: "970431", code: "EIB", name: "Eximbank" },
  { bin: "970449", code: "LPB", name: "LPBank" },
  { bin: "970428", code: "NAB", name: "Nam A Bank" },
  { bin: "970409", code: "BAB", name: "Bac A Bank" },
  { bin: "970425", code: "ABB", name: "ABBANK" },
  { bin: "970454", code: "BVB", name: "BVBank (Bản Việt)" },
  { bin: "970452", code: "KLB", name: "KienlongBank" },
  { bin: "970412", code: "PVCB", name: "PVcomBank" },
  { bin: "970429", code: "SCB", name: "SCB" },
  { bin: "970419", code: "NCB", name: "NCB" },
  { bin: "970400", code: "SGB", name: "Saigonbank" },
  { bin: "970427", code: "VAB", name: "VietABank" },
  { bin: "970433", code: "VIETBANK", name: "VietBank" },
  { bin: "970430", code: "PGB", name: "PGBank" },
  { bin: "970438", code: "BVBANK", name: "BaoViet Bank" },
  { bin: "970424", code: "SHBVN", name: "Shinhan Bank" },
  { bin: "970457", code: "WVN", name: "Woori Bank" },
  { bin: "970458", code: "UOB", name: "UOB" },
  { bin: "970410", code: "SCVN", name: "Standard Chartered" },
  { bin: "546034", code: "CAKE", name: "Cake by VPBank" },
  { bin: "546035", code: "UBANK", name: "Ubank by VPBank" },
  { bin: "963388", code: "TIMO", name: "Timo" },
];

/** Tim ngan hang theo ma BIN (null neu khong co trong danh sach) */
export const bankByBin = (/** @type {string} */ bin) => VIETQR_BANKS.find((b) => b.bin === bin) || null;

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) - EMVCo muc 63 @param {string} input */
export const crc16ccitt = (input) => {
  // Gia tri khoi tao theo chuan CRC-16/CCITT-FALSE
  let crc = 0xffff;
  for (const byte of Buffer.from(input, "utf8")) {
    // Dua tung byte vao 8 bit cao, roi dich tung bit va XOR voi da thuc 0x1021
    crc ^= byte << 8;
    for (let i = 0; i < 8; i += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
};

/** 1 truong TLV: ma (2 so) + do dai byte cua gia tri (2 so) + gia tri @param {string} id @param {string} value */
const tlv = (id, value) => `${id}${String(Buffer.byteLength(value, "utf8")).padStart(2, "0")}${value}`;

/**
 * Noi dung chuyen khoan: bo dau, chi chu/so/khoang trang, toi da 25 ky tu
 * (nhieu ung dung ngan hang cat hoac tu choi noi dung dai / co dau).
 * @param {unknown} text
 */
export const sanitizeQrMessage = (text, max = 25) =>
  stripDiacritics(text)
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();

/**
 * @param {{ bin: string, accountNumber: string, amount?: number | null, message?: string | null }} input
 * @returns {string}
 */
export const buildVietQrPayload = ({ bin, accountNumber, amount = null, message = null }) => {
  if (!/^\d{6}$/.test(bin)) throw new Error("Mã BIN ngân hàng phải gồm 6 chữ số");
  const account = String(accountNumber).replace(/\s+/g, "");
  if (!/^[0-9A-Za-z]{4,19}$/.test(account)) throw new Error("Số tài khoản không hợp lệ");
  // Co so tien -> QR "dong" (12): nguoi quet khong sua duoc so tien; khong co -> QR "tinh" (11)
  const hasAmount = amount !== null && amount !== undefined && Number(amount) > 0;
  // Nguoi nhan: BIN ngan hang + so tai khoan
  const beneficiary = tlv("00", bin) + tlv("01", account);
  // Truong 38: dinh danh NAPAS (A000000727) + nguoi nhan + dich vu chuyen nhanh toi tai khoan (QRIBFTTA)
  const merchant = tlv("00", "A000000727") + tlv("01", beneficiary) + tlv("02", "QRIBFTTA");
  const note = sanitizeQrMessage(message);
  let payload =
    tlv("00", "01") +
    tlv("01", hasAmount ? "12" : "11") +
    tlv("38", merchant) +
    tlv("53", "704") +
    (hasAmount ? tlv("54", String(Math.round(Number(amount)))) : "") +
    tlv("58", "VN") +
    (note ? tlv("62", tlv("08", note)) : "");
  // Truong CRC (63, dai 04) duoc tinh tren toan bo chuoi ke ca "6304" roi noi vao cuoi
  payload += "6304";
  return payload + crc16ccitt(payload);
};

/** Doc chuoi TLV (kiem thu / debug) @param {string} payload @returns {Record<string, string>} */
export const parseTlv = (payload) => {
  /** @type {Record<string, string>} */
  const out = {};
  let i = 0;
  while (i + 4 <= payload.length) {
    const id = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    out[id] = payload.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
};
