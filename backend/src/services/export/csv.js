/** Xuat giao dich ra CSV va nhap giao dich tu CSV (cap nhat so du vi trong 1 transaction DB) */
import { Op } from "sequelize";
import { Category, Transaction, Wallet } from "../../models/index.js";
import { badRequest } from "../../utils/errors.js";
import { createTransactionWithBalance } from "../transactionService.js";
import { withTransaction } from "../../utils/dbTransaction.js";
import { toCents } from "../../utils/money.js";
import { csvEscape, parseAmount, parseCsv, parseCsvDate, parseCsvTime, parseTransactionType } from "./parsers.js";

/** Xuat giao dich trong khoang ngay ra CSV (cot tieng Viet, nhap lai duoc bang importTransactionsFromCsv) */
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

/** Nhap giao dich tu CSV (toi da 1000 dong): tim vi / danh muc theo ten, bo qua dong trung neu skipDuplicates */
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
