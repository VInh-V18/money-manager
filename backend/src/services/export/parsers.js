/**
 * Doc du lieu nguoi dung tai len: CSV (RFC 4180, BOM, dau ; hoac ,), so tien dang VN (1.234.567,
 * 50k, 1,5tr...), ngay/gio nhieu dinh dang. Ghi CSV an toan (chan CSV injection).
 */
import { MAX_AMOUNT } from "../../utils/money.js";
import { isValidDateOnly } from "../../utils/date.js";

/**
 * Escape 1 o CSV. Chuoi bat dau bang = + - @ tab CR bi Excel/Sheets hieu la cong thuc
 * (CSV injection, vd =HYPERLINK(...)) -> them dau ' phia truoc. So thi giu nguyen.
 */
export const csvEscape = (value) => {
  let text = value === null || value === undefined ? "" : String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/**
 * Parse CSV theo RFC 4180, doc tung ky tu tren TOAN BO noi dung (khong split theo dong
 * truoc) -> o co dau ngoac kep chua xuong dong (ghi chu nhieu dong) khong bi cat doi.
 * Ho tro dau phan cach "," hoac ";" (Excel ban tieng Viet hay xuat ";").
 * Tra ve mang cac dong, moi dong { cells, line } voi line = so dong bat dau trong file.
 */
export const parseCsvRecords = (text) => {
  const src = String(text || "").replace(/^\uFEFF/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const delimiter =
    (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";

  const records = [];
  let cells = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let recordLine = 1;

  // Ket thuc 1 o: dua vao dong hien tai
  const endCell = () => {
    cells.push(cell);
    cell = "";
  };
  // Ket thuc 1 dong: bo dong trong, nho so dong bat dau de bao loi chinh xac
  const endRecord = () => {
    endCell();
    if (cells.some((c) => c.trim() !== "")) records.push({ cells, line: recordLine });
    cells = [];
    recordLine = line;
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        if (ch === "\n") line++;
        cell += ch;
      }
    } else if (ch === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (ch === delimiter) {
      endCell();
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      line++;
      endRecord();
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || cells.length > 0) endRecord();
  return records;
};

/** Bo dau ' ma csvEscape them vao truoc cong thuc khi xuat -> import lai nguyen ban */
const unescapeCsvText = (value) => {
  const text = String(value ?? "").trim();
  return /^'[=+\-@\t\r]/.test(text) ? text.slice(1) : text;
};

/** CSV -> mang object theo ten cot (dong dau la tieu de, ten cot chu thuong) */
export const parseCsv = (text) => {
  const records = parseCsvRecords(text);
  if (records.length < 2) return [];
  const headers = records[0].cells.map((h) => h.trim().toLowerCase());
  return records.slice(1).map(({ cells, line }) =>
    headers.reduce(
      (row, header, col) => {
        row[header] = unescapeCsvText(cells[col]);
        return row;
      },
      { __line: line }
    )
  );
};

/** "income" / "thu" / "thu nhap" -> income; "expense" / "chi" / "chi tieu" -> expense; khac -> null */
export const parseTransactionType = (value) => {
  const normalized = String(value || "").trim().toLowerCase();
  if (["income", "thu", "thu nhap", "thu nhập"].includes(normalized)) return "income";
  if (["expense", "chi", "chi tieu", "chi tiêu"].includes(normalized)) return "expense";
  return null;
};

const AMOUNT_SUFFIXES = [
  [/(tỷ|ty|tỉ|ti|b)$/, 1_000_000_000],
  [/(triệu|trieu|tr|m)$/, 1_000_000],
  [/(nghìn|nghin|ngàn|ngan|k)$/, 1_000],
];

/**
 * Doc so tien theo nhieu dinh dang hay gap:
 *   "1500000", "1.500.000", "1,500,000", "1.500.000 đ", "1,234.56", "1.234,56",
 *   "12.5" (thap phan), "150k", "1.5tr", "2 triệu", "-50000" (lay tri tuyet doi).
 * Mot dau phan cach duy nhat + dung 3 chu so phia sau => phan nghin (1.500 = 1500).
 */
export const parseAmount = (value) => {
  let text = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/(vnđ|vnd|đồng|dong|đ|₫|\$|usd)$/g, "")
    .replace(/^(₫|\$)/, "");
  let multiplier = 1;
  for (const [re, mul] of AMOUNT_SUFFIXES) {
    if (re.test(text)) {
      text = text.replace(re, "");
      multiplier = mul;
      break;
    }
  }
  text = text.replace(/^[-+]/, "");
  if (!/^\d[\d.,]*$/.test(text)) return null;

  const lastDot = text.lastIndexOf(".");
  const lastComma = text.lastIndexOf(",");
  let normalized;
  if (lastDot !== -1 && lastComma !== -1) {
    // ca hai: dau xuat hien sau cung la dau thap phan
    const dec = lastDot > lastComma ? "." : ",";
    const thousands = dec === "." ? "," : ".";
    normalized = text.split(thousands).join("").replace(dec, ".");
  } else if (lastDot !== -1 || lastComma !== -1) {
    const sep = lastDot !== -1 ? "." : ",";
    const parts = text.split(sep);
    const groupedThousands =
      parts.length > 2 || (multiplier === 1 && parts.length === 2 && parts[1].length === 3);
    if (groupedThousands) {
      if (!parts.slice(1).every((p) => p.length === 3)) return null;
      normalized = parts.join("");
    } else {
      normalized = parts.join(".");
    }
  } else {
    normalized = text;
  }

  const amount = Math.round(Number(normalized) * multiplier * 100) / 100;
  return Number.isFinite(amount) && amount > 0 && amount <= MAX_AMOUNT ? amount : null;
};

/**
 * "2026-12-04", "2026-12-04 08:00:00", "04/12/2026", "4-12-2026", "04/12/2026 08:15:30"
 * hoac Date (o ngay cua Excel, gio UTC) -> "2026-12-04" (hoac null)
 */
export const parseCsvDate = (value) => {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const pad = (n) => String(n).padStart(2, "0");
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
  }
  const text = String(value ?? "").trim();
  let y;
  let m;
  let d;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(text);
  if (match) [, y, m, d] = match;
  else if ((match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T,]+\d{1,2}:\d{2}(?::\d{2})?.*)?$/.exec(text))) [, d, m, y] = match;
  else return null;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isValidDateOnly(iso) ? iso : null;
};

/** "H:mm" hoac "HH:mm:ss" -> "HH:mm:ss"; gio khong hop le -> null */
export const parseCsvTime = (value) => {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const [h, mi, se = "00"] = [Number(match[1]), match[2], match[3]];
  if (h > 23 || Number(mi) > 59 || Number(se) > 59) return null;
  return `${String(h).padStart(2, "0")}:${mi}:${se}`;
};
