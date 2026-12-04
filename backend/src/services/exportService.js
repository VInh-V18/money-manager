import path from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { Op } from "sequelize";
import {
  Transaction,
  Wallet,
  Category,
  Budget,
  FinancialGoal,
  Debt,
  FixedExpense,
  ExpenseTemplate,
  WalletTransfer,
  Notification,
  ActivityLog,
  LoginHistory,
  WalletBalanceHistory,
  User,
  sequelize,
} from "../models/index.js";
import { badRequest, conflictError } from "../utils/errors.js";
import { jsonFieldEquals } from "../utils/sqlJson.js";
import { getReportByRange } from "./reportService.js";
import { createTransactionWithBalance } from "./transactionService.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { MAX_AMOUNT, toCents } from "../utils/money.js";
import { isValidDateOnly } from "../utils/date.js";

const formatVND = (n) =>
  new Intl.NumberFormat("vi-VN").format(Math.round(Number(n) || 0)) + " đ";

// Helvetica chuan cua PDF khong co glyph tieng Viet (ra chu loi "B?O C?O").
// Nhung font DejaVu (giay phep tu do, xem assets/fonts/LICENSE-DejaVu.txt).
const FONT_DIR = fileURLToPath(new URL("../assets/fonts/", import.meta.url));
const PDF_FONT = path.join(FONT_DIR, "DejaVuSans.ttf");
const PDF_FONT_BOLD = path.join(FONT_DIR, "DejaVuSans-Bold.ttf");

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
  const src = String(text || "").replace(/^﻿/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const delimiter =
    (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";

  const records = [];
  let cells = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let recordLine = 1;

  const endCell = () => {
    cells.push(cell);
    cell = "";
  };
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

const parseCsv = (text) => {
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

const parseTransactionType = (value) => {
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

const parseCsvTime = (value) => {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const [h, mi, se = "00"] = [Number(match[1]), match[2], match[3]];
  if (h > 23 || Number(mi) > 59 || Number(se) > 59) return null;
  return `${String(h).padStart(2, "0")}:${mi}:${se}`;
};

/**
 * Xuat Excel: 1 sheet danh sach giao dich + 1 sheet tong hop
 */
export const exportTransactionsToExcel = async (userId, fromDate, toDate) => {
  const txs = await Transaction.findAll({
    where: {
      userId,
      transactionDate: { [Op.between]: [fromDate, toDate] },
    },
    include: [
      { model: Wallet, attributes: ["id", "name", "currency"] },
      { model: Category, attributes: ["id", "name", "type"] },
    ],
    order: [["transactionDate", "DESC"]],
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = "Money Manager";
  wb.created = new Date();

  // ===== Sheet 1: Danh sach =====
  const ws = wb.addWorksheet("Giao dịch");
  ws.columns = [
    { header: "Ngày", key: "date", width: 12 },
    { header: "Loại", key: "type", width: 10 },
    { header: "Mô tả", key: "desc", width: 40 },
    { header: "Danh mục", key: "category", width: 20 },
    { header: "Ví", key: "wallet", width: 20 },
    { header: "Số tiền", key: "amount", width: 18 },
    { header: "Tiền tệ", key: "currency", width: 8 },
    { header: "Quy đổi", key: "baseAmount", width: 18 },
    { header: "Ghi chú", key: "note", width: 30 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF3B82F6" },
  };
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };

  txs.forEach((tx) => {
    ws.addRow({
      date: tx.transactionDate,
      type: tx.type === "income" ? "Thu" : "Chi",
      desc: tx.description || "",
      category: tx.Category?.name || "",
      wallet: tx.Wallet?.name || "",
      amount: Number(tx.amount),
      currency: tx.Wallet?.currency || "VND",
      baseAmount: tx.baseAmount === null ? null : Number(tx.baseAmount),
      note: tx.note || "",
    });
  });

  ws.getColumn("amount").numFmt = "#,##0.##";
  ws.getColumn("baseAmount").numFmt = "#,##0.##";

  // ===== Sheet 2: Tong hop =====
  const sumSheet = wb.addWorksheet("Tổng hợp");
  const report = await getReportByRange(userId, fromDate, toDate);
  sumSheet.columns = [
    { header: "Chỉ tiêu", key: "k", width: 30 },
    { header: "Giá trị", key: "v", width: 25 },
  ];
  sumSheet.getRow(1).font = { bold: true };
  sumSheet.addRows([
    { k: "Khoảng thời gian", v: `${fromDate} - ${toDate}` },
    { k: "Tổng thu", v: report.summary.income },
    { k: "Tổng chi", v: report.summary.expense },
    { k: "Còn lại", v: report.summary.net },
    { k: "Tỉ lệ tiết kiệm (%)", v: report.summary.savingRate },
    { k: "Số GD thu", v: report.summary.incomeCount },
    { k: "Số GD chi", v: report.summary.expenseCount },
  ]);

  return wb.xlsx.writeBuffer();
};

export const exportTransactionsToCsv = async (userId, fromDate, toDate) => {
  const txs = await Transaction.findAll({
    where: {
      userId,
      transactionDate: { [Op.between]: [fromDate, toDate] },
    },
    include: [
      { model: Wallet, attributes: ["id", "name", "currency"] },
      { model: Category, attributes: ["id", "name", "type"] },
    ],
    order: [
      ["transactionDate", "DESC"],
      ["id", "DESC"],
    ],
  });

  const headers = [
    "transactionDate",
    "transactionTime",
    "type",
    "amount",
    "currency",
    "wallet",
    "category",
    "description",
    "note",
    "tags",
  ];
  const rows = txs.map((tx) => [
    tx.transactionDate,
    tx.transactionTime || "",
    tx.type,
    Number(tx.amount),
    tx.Wallet?.currency || "VND",
    tx.Wallet?.name || "",
    tx.Category?.name || "",
    tx.description || "",
    tx.note || "",
    Array.isArray(tx.metadata?.tags) ? tx.metadata.tags.join(";") : "",
  ]);
  return [headers, ...rows]
    .map((row) => row.map(csvEscape).join(","))
    .join("\r\n");
};

export const importTransactionsFromCsv = async (userId, text, { skipDuplicates = true } = {}) => {
  const rows = parseCsv(text);
  if (rows.length === 0) throw badRequest("File CSV không có dữ liệu");
  if (rows.length > 1000) throw badRequest("Chỉ được import tối đa 1000 dòng mỗi lần");

  const [wallets, categories] = await Promise.all([
    Wallet.findAll({ where: { userId, isActive: true } }),
    Category.findAll({ where: { userId } }),
  ]);
  const walletByName = new Map(wallets.map((w) => [String(w.name).trim().toLowerCase(), w]));
  const categoryByName = new Map(
    categories.map((c) => [`${c.type}:${String(c.name).trim().toLowerCase()}`, c])
  );

  const errors = [];
  let imported = 0;
  let skipped = 0;
  // Chong import trung: voi moi "dau van tay" (vi, loai, so tien, ngay, mo ta), so dong
  // trong file duoc bo qua = so GD giong het da co TRUOC khi import. Vi vay 2 ly ca phe
  // giong nhau trong cung 1 file van vao du, con import lai file cu thi khong nhan doi.
  const baseline = new Map();
  const seenInFile = new Map();

  for (const row of rows) {
    const type = parseTransactionType(row.type || row.loai || row["loại"]);
    const amount = parseAmount(row.amount || row["so tien"] || row["số tiền"]);
    const rawDate = row.transactiondate || row.date || row.ngay || row["ngày"];
    const transactionDate = parseCsvDate(rawDate);
    const walletName = row.wallet || row.vi || row["ví"];
    const categoryName = row.category || row["danh muc"] || row["danh mục"];
    const description = (row.description || row["mo ta"] || row["mô tả"] || "").slice(0, 255);
    const tags = String(row.tags || row.tag || "")
      .split(/[;,]/)
      .map((tag) => tag.trim().replace(/^#/, ""))
      .filter(Boolean);
    const wallet = walletByName.get(String(walletName || "").trim().toLowerCase());
    const category = categoryName
      ? categoryByName.get(`${type}:${String(categoryName).trim().toLowerCase()}`)
      : null;

    const missing = [];
    if (!type) missing.push("loại (thu/chi)");
    if (!amount) missing.push("số tiền");
    if (!transactionDate) missing.push(rawDate ? `ngày "${rawDate}" không hợp lệ` : "ngày");
    if (!wallet) missing.push(walletName ? `ví "${walletName}" không tồn tại hoặc đã tắt` : "ví");
    if (missing.length) {
      errors.push({ line: row.__line, reason: `Thiếu/sai: ${missing.join(", ")}` });
      continue;
    }
    if (categoryName && !category) {
      errors.push({ line: row.__line, reason: `Danh mục "${categoryName}" không tồn tại hoặc sai loại` });
      continue;
    }

    if (skipDuplicates) {
      const key = [wallet.id, type, toCents(amount), transactionDate, description].join("|");
      if (!baseline.has(key)) {
        baseline.set(
          key,
          await Transaction.count({
            where: { userId, walletId: wallet.id, type, amount, transactionDate, description },
          })
        );
      }
      const seen = seenInFile.get(key) || 0;
      seenInFile.set(key, seen + 1);
      if (seen < baseline.get(key)) {
        skipped++;
        continue;
      }
    }

    try {
      await withTransaction((dbTx) =>
        createTransactionWithBalance(
          userId,
          {
            walletId: wallet.id,
            categoryId: category?.id || null,
            type,
            subType: "regular",
            amount,
            description,
            note: (row.note || row["ghi chu"] || row["ghi chú"] || "").slice(0, 1000),
            transactionDate,
            transactionTime: parseCsvTime(row.transactiontime || row.time || row["giờ"]),
            metadata: tags.length ? { tags } : null,
          },
          dbTx,
          { allowNegative: true }
        )
      );
      imported++;
    } catch (err) {
      errors.push({ line: row.__line, reason: err.message || "Không import được" });
    }
  }

  return { imported, skipped, failed: errors.length, errors: errors.slice(0, 50) };
};

/**
 * Xuat PDF bao cao tom tat
 */
export const exportReportToPDF = async (userId, fromDate, toDate) => {
  const report = await getReportByRange(userId, fromDate, toDate);
  const doc = new PDFDocument({ margin: 50, size: "A4", info: { Title: "Báo cáo tài chính" } });
  doc.registerFont("Regular", PDF_FONT);
  doc.registerFont("Bold", PDF_FONT_BOLD);
  doc.font("Regular");

  // gom buffer cua stream
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  const done = new Promise((resolve) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
  });

  // ===== Header =====
  doc.fontSize(20).text("BÁO CÁO TÀI CHÍNH", { align: "center" });
  doc.moveDown(0.5);
  doc.fontSize(11).fillColor("#666").text(`Từ ${fromDate} đến ${toDate}`, { align: "center" });
  doc.moveDown(2);

  // ===== Tong quat =====
  doc.fillColor("black").fontSize(14).text("Tổng quát", { underline: true });
  doc.moveDown(0.5);
  doc.fontSize(11);
  const lines = [
    ["Tổng thu", formatVND(report.summary.income)],
    ["Tổng chi", formatVND(report.summary.expense)],
    ["Còn lại", formatVND(report.summary.net)],
    ["Tỉ lệ tiết kiệm", `${report.summary.savingRate}%`],
    ["Số giao dịch thu", String(report.summary.incomeCount)],
    ["Số giao dịch chi", String(report.summary.expenseCount)],
  ];
  lines.forEach(([k, v]) => {
    doc.text(`${k}: `, { continued: true }).font("Bold").text(v).font("Regular");
  });

  doc.moveDown(1.5);

  // ===== Theo danh muc =====
  doc.fontSize(14).text("Chi tiết theo danh mục", { underline: true });
  doc.moveDown(0.5);
  doc.fontSize(11);
  const expenseCats = report.byCategory.filter((c) => c.type === "expense");
  if (expenseCats.length === 0) {
    doc.fillColor("#999").text("(Không có dữ liệu)").fillColor("black");
  } else {
    expenseCats.forEach((c) => {
      const name = c.category?.name || "(không)";
      doc.text(`- ${name}: `, { continued: true })
        .font("Bold")
        .text(formatVND(c.total), { continued: true })
        .font("Regular")
        .text(` (${c.count} GD)`);
    });
  }

  doc.moveDown(1.5);

  // ===== Top giao dich lon =====
  doc.fontSize(14).text("Top 5 khoản chi lớn nhất", { underline: true });
  doc.moveDown(0.5);
  doc.fontSize(11);
  if (report.topTransactions.length === 0) {
    doc.fillColor("#999").text("(Không có dữ liệu)").fillColor("black");
  } else {
    report.topTransactions.forEach((t, i) => {
      doc.text(`${i + 1}. ${t.description || "(không mô tả)"}: `, { continued: true })
        .font("Bold")
        .text(formatVND(t.amount), { continued: true })
        .font("Regular")
        .text(` - ${t.transactionDate}`);
    });
  }

  doc.moveDown(2);
  doc.fontSize(9).fillColor("#999")
    .text(`Tạo bởi Money Manager | ${new Date().toLocaleString("vi-VN")}`, { align: "center" });

  doc.end();
  return done;
};

/**
 * Backup JSON du lieu ca nhan cua user. Khong bao gom password/token/OTP.
 */
export const exportUserBackupJson = async (user) => {
  const userId = user.id;
  const [
    wallets,
    categories,
    transactions,
    budgets,
    goals,
    debts,
    fixedExpenses,
    templates,
    walletTransfers,
    notifications,
    activityLogs,
    loginHistory,
    walletBalanceHistories,
  ] = await Promise.all([
    Wallet.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    Category.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    Transaction.findAll({ where: { userId }, paranoid: false, order: [["transactionDate", "DESC"], ["id", "DESC"]] }),
    Budget.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    FinancialGoal.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    Debt.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    FixedExpense.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    ExpenseTemplate.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    WalletTransfer.findAll({ where: { userId }, order: [["id", "ASC"]] }),
    Notification.findAll({ where: { userId }, order: [["id", "ASC"]] }),
    ActivityLog.findAll({ where: { userId }, order: [["id", "ASC"]] }),
    LoginHistory.findAll({ where: { userId }, order: [["id", "ASC"]] }),
    WalletBalanceHistory.findAll({ where: { userId }, order: [["id", "ASC"]] }),
  ]);

  const safeUser = user.toJSON();
  delete safeUser.hashedPassword;
  delete safeUser.failedLoginCount;
  delete safeUser.lockedUntil;

  return {
    version: 1,
    app: "money-manager",
    exportedAt: new Date().toISOString(),
    user: safeUser,
    data: {
      wallets,
      categories,
      transactions,
      budgets,
      goals,
      debts,
      fixedExpenses,
      templates,
      walletTransfers,
      notifications,
      activityLogs,
      loginHistory,
      walletBalanceHistories,
    },
  };
};

const pickFields = (source, fields, extra = {}) => {
  const output = { ...extra };
  for (const field of fields) {
    if (source?.[field] !== undefined) output[field] = source[field];
  }
  return output;
};

const WALLET_FIELDS = [
  "name",
  "type",
  "balance",
  "initialBalance",
  "currency",
  "color",
  "icon",
  "note",
  "isActive",
  "excludeFromTotal",
];
const CATEGORY_FIELDS = ["name", "type", "icon", "color", "monthlyBudget", "note", "isSystem", "sortOrder"];
const TRANSACTION_FIELDS = [
  "type",
  "subType",
  "amount",
  "description",
  "note",
  "transactionDate",
  "transactionTime",
  "receiptUrl",
  "metadata",
];
const BUDGET_FIELDS = [
  "name",
  "amount",
  "period",
  "startDate",
  "endDate",
  "warnThreshold",
  "strictMode",
  "isActive",
  "note",
];
const GOAL_FIELDS = [
  "name",
  "targetAmount",
  "currentAmount",
  "targetDate",
  "startDate",
  "icon",
  "color",
  "status",
  "note",
];
const DEBT_FIELDS = [
  "type",
  "personName",
  "personPhone",
  "amount",
  "paidAmount",
  "borrowedDate",
  "dueDate",
  "status",
  "note",
];
const FIXED_EXPENSE_FIELDS = [
  "name",
  "amount",
  "frequency",
  "customIntervalDays",
  "dayOfMonth",
  "dayOfWeek",
  "startDate",
  "endDate",
  "nextDueDate",
  "lastGeneratedDate",
  "autoDeduct",
  "remindDaysBefore",
  "isActive",
  "note",
];
const TEMPLATE_FIELDS = [
  "name",
  "defaultAmount",
  "type",
  "icon",
  "color",
  "defaultNote",
  "isPinned",
  "sortOrder",
  "usageCount",
];

const MAX_RESTORE_ROWS = 50_000;

/**
 * Khoi phuc backup JSON vao tai khoan hien tai.
 *   - Bo qua ban ghi da xoa mem (deletedAt) -> so du vi khop voi giao dich duoc khoi phuc
 *   - Moi file backup chi khoi phuc 1 lan (dau van tay luu trong activity log)
 */
export const restoreUserBackupJson = async (userId, backup, { fingerprint, ipAddress } = {}) => {
  if (!backup || backup.app !== "money-manager" || !backup.data) {
    throw badRequest("File backup không hợp lệ");
  }

  const data = backup.data;
  const alive = (rows) => (Array.isArray(rows) ? rows.filter((r) => r && typeof r === "object" && !r.deletedAt) : []);
  const sourceWallets = alive(data.wallets);
  const sourceCategories = alive(data.categories);
  const sourceTransactions = alive(data.transactions);
  const sourceBudgets = alive(data.budgets);
  const sourceGoals = alive(data.goals);
  const sourceDebts = alive(data.debts);
  const sourceFixedExpenses = alive(data.fixedExpenses);
  const sourceTemplates = alive(data.templates);
  const totalRows = [sourceWallets, sourceCategories, sourceTransactions, sourceBudgets, sourceGoals, sourceDebts, sourceFixedExpenses, sourceTemplates]
    .reduce((s, a) => s + a.length, 0);
  if (totalRows > MAX_RESTORE_ROWS) throw badRequest(`Backup quá lớn (tối đa ${MAX_RESTORE_ROWS} bản ghi)`);

  return withTransaction(async (dbTx) => {
    // khoa user -> 2 lan khoi phuc dong thoi duoc xu ly tuan tu
    await User.findByPk(userId, { transaction: dbTx, lock: dbTx.LOCK.UPDATE });
    if (fingerprint) {
      const already = await ActivityLog.count({
        where: {
          userId,
          action: "restore_backup",
          [Op.and]: [jsonFieldEquals("payload", "fingerprint", fingerprint)],
        },
        transaction: dbTx,
      });
      if (already) throw conflictError("File backup này đã được khôi phục trước đó");
    }

    const walletIdMap = new Map();
    const categoryIdMap = new Map();

    for (const wallet of sourceWallets) {
      const created = await Wallet.create(
        pickFields(wallet, WALLET_FIELDS, { userId }),
        { transaction: dbTx }
      );
      walletIdMap.set(Number(wallet.id), created.id);
    }

    const pendingCategoryParents = [];
    for (const category of sourceCategories) {
      const created = await Category.create(
        pickFields(category, CATEGORY_FIELDS, { userId, parentId: null }),
        { transaction: dbTx }
      );
      categoryIdMap.set(Number(category.id), created.id);
      if (category.parentId) {
        pendingCategoryParents.push({ created, oldParentId: Number(category.parentId) });
      }
    }
    for (const item of pendingCategoryParents) {
      const mappedParentId = categoryIdMap.get(item.oldParentId);
      if (mappedParentId) {
        await item.created.update({ parentId: mappedParentId }, { transaction: dbTx });
      }
    }

    let transactions = 0;
    for (const tx of sourceTransactions) {
      const walletId = walletIdMap.get(Number(tx.walletId));
      if (!walletId) continue;
      await Transaction.create(
        pickFields(tx, TRANSACTION_FIELDS, {
          userId,
          walletId,
          categoryId: tx.categoryId ? categoryIdMap.get(Number(tx.categoryId)) || null : null,
        }),
        { transaction: dbTx }
      );
      transactions++;
    }

    let budgets = 0;
    for (const budget of sourceBudgets) {
      await Budget.create(
        pickFields(budget, BUDGET_FIELDS, {
          userId,
          categoryId: budget.categoryId ? categoryIdMap.get(Number(budget.categoryId)) || null : null,
        }),
        { transaction: dbTx }
      );
      budgets++;
    }

    let goals = 0;
    for (const goal of sourceGoals) {
      await FinancialGoal.create(
        pickFields(goal, GOAL_FIELDS, {
          userId,
          walletId: goal.walletId ? walletIdMap.get(Number(goal.walletId)) || null : null,
        }),
        { transaction: dbTx }
      );
      goals++;
    }

    let debts = 0;
    for (const debt of sourceDebts) {
      await Debt.create(
        pickFields(debt, DEBT_FIELDS, {
          userId,
          walletId: debt.walletId ? walletIdMap.get(Number(debt.walletId)) || null : null,
        }),
        { transaction: dbTx }
      );
      debts++;
    }

    let fixedExpenses = 0;
    for (const fixedExpense of sourceFixedExpenses) {
      const walletId = fixedExpense.walletId ? walletIdMap.get(Number(fixedExpense.walletId)) || null : null;
      if (!walletId) continue;
      await FixedExpense.create(
        pickFields(fixedExpense, FIXED_EXPENSE_FIELDS, {
          userId,
          walletId,
          categoryId: fixedExpense.categoryId
            ? categoryIdMap.get(Number(fixedExpense.categoryId)) || null
            : null,
        }),
        { transaction: dbTx }
      );
      fixedExpenses++;
    }

    let templates = 0;
    for (const template of sourceTemplates) {
      await ExpenseTemplate.create(
        pickFields(template, TEMPLATE_FIELDS, {
          userId,
          walletId: template.walletId ? walletIdMap.get(Number(template.walletId)) || null : null,
          categoryId: template.categoryId ? categoryIdMap.get(Number(template.categoryId)) || null : null,
        }),
        { transaction: dbTx }
      );
      templates++;
    }

    const summary = {
      wallets: walletIdMap.size,
      categories: categoryIdMap.size,
      transactions,
      budgets,
      goals,
      debts,
      fixedExpenses,
      templates,
    };
    await ActivityLog.create(
      { userId, action: "restore_backup", entityType: "user", entityId: userId, payload: { fingerprint, summary }, ipAddress },
      { transaction: dbTx }
    );
    return summary;
  });
};
