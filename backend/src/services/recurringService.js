/**
 * Phat hien khoan thu / chi lap lai tu lich su giao dich (vd Netflix moi thang, tien nha) de goi y tao
 * chi phi co dinh. Gom giao dich theo mo ta da chuan hoa, doan chu ky va so tien thuong gap.
 */

import { Op } from "sequelize";
import { Category, FixedExpense, RecurringDismissal, Transaction, Wallet } from "../models/index.js";
import { addDays, daysBetween, formatDate, parseDateOnly, today } from "../utils/date.js";
import { roundMoney } from "../utils/money.js";
import { dropTimeWords, toLetterKey } from "../utils/text.js";

/**
 * Phat hien khoan thu/chi lap lai (Netflix, tien nha, luong...) tu lich su giao dich:
 *  - gom theo mo ta da chuan hoa (bo dau, so, ky tu) + loai thu/chi
 *  - can >= 3 lan, khoang cach deu (tuan / 2 tuan / thang) va so tien on dinh
 *  - van con "song" (lan gan nhat chua qua 1,5 chu ky)
 *  - bo qua khoan da co chi co dinh tuong ung hoac nguoi dung da bo qua
 */

/** "Tiền điện tháng 11/2026" -> "tien dien" (bo dau, so, tu chi thoi gian) @param {unknown} text */
export const normalizeDescription = (text) => dropTimeWords(toLetterKey(text));

const PATTERNS = [
  { frequency: "weekly", min: 6, max: 8, intervalDays: 7, label: "hàng tuần" },
  { frequency: "custom", min: 13, max: 16, intervalDays: 14, label: "2 tuần/lần" },
  { frequency: "monthly", min: 26, max: 35, intervalDays: 30, label: "hàng tháng" },
];

/** Trung vi (it bi anh huong boi gia tri bat thuong hon trung binh) */
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** Gia tri xuat hien nhieu nhat */
const mostCommon = (values) => {
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
};

/** Ngay du kien ke tiep: thang -> giu ngay trong thang cua lan gan nhat */
const nextExpected = (lastDate, pattern) => {
  if (pattern.frequency === "monthly") {
    const d = parseDateOnly(lastDate);
    const day = d.getDate();
    const next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    next.setDate(Math.min(day, lastDay));
    return formatDate(next);
  }
  return formatDate(addDays(parseDateOnly(lastDate), pattern.intervalDays));
};

/** Khoa nhan dien 1 nhom giao dich lap lai: "<loai>:<mo ta chuan hoa>" */
const keyOf = (type, normalized) => `${type}:${normalized}`;

/**
 * @param {number} userId
 * @param {{ type?: "expense"|"income", lookbackDays?: number, includeExisting?: boolean, includeDismissed?: boolean }} [options]
 */
export const detectRecurring = async (userId, options = {}) => {
  const { type, lookbackDays = 200, includeExisting = false, includeDismissed = false } = options;
  const todayStr = formatDate(today());
  const from = formatDate(addDays(today(), -lookbackDays));

  const [rows, fixed, dismissed] = await Promise.all([
    Transaction.findAll({
      where: {
        userId,
        transactionDate: { [Op.between]: [from, todayStr] },
        fixedExpenseId: null,
        ...(type ? { type } : {}),
      },
      attributes: ["id", "type", "amount", "baseAmount", "description", "transactionDate", "walletId", "categoryId", "metadata"],
      include: [{ model: Category, attributes: ["id", "name"] }],
      order: [["transactionDate", "ASC"], ["id", "ASC"]],
    }),
    includeExisting ? [] : FixedExpense.findAll({ where: { userId, isActive: true }, attributes: ["name", "amount", "categoryId"] }),
    includeDismissed ? [] : RecurringDismissal.findAll({ where: { userId }, attributes: ["key"] }),
  ]);
  const dismissedKeys = new Set(dismissed.map((d) => d.key));
  const fixedNames = fixed.map((f) => ({ name: normalizeDescription(f.name), amount: Number(f.amount), categoryId: f.categoryId }));

  const groups = new Map();
  for (const tx of rows) {
    if (tx.metadata?.reconciliationId) continue; // dieu chinh doi soat khong phai khoan lap lai
    const normalized = normalizeDescription(tx.description);
    if (normalized.length < 3) continue; // khong mo ta -> khong du can cu
    const key = keyOf(tx.type, normalized);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tx);
  }

  const suggestions = [];
  for (const [key, items] of groups.entries()) {
    if (items.length < 3 || dismissedKeys.has(key)) continue;
    // nhieu giao dich cung ngay (vd 2 ly ca phe) tinh la 1 lan
    const byDate = new Map();
    for (const tx of items) {
      const prev = byDate.get(tx.transactionDate);
      if (!prev || Number(tx.amount) > Number(prev.amount)) byDate.set(tx.transactionDate, tx);
    }
    const occurrences = [...byDate.values()];
    if (occurrences.length < 3) continue;

    const intervals = [];
    for (let i = 1; i < occurrences.length; i += 1) {
      intervals.push(daysBetween(occurrences[i - 1].transactionDate, occurrences[i].transactionDate));
    }
    const typical = median(intervals);
    const pattern = PATTERNS.find((p) => typical >= p.min && typical <= p.max);
    if (!pattern) continue;
    const regular = intervals.filter((d) => Math.abs(d - typical) <= Math.max(3, typical * 0.25)).length / intervals.length;
    if (regular < 0.75) continue;

    const amounts = occurrences.map((tx) => Number(tx.amount));
    const mean = amounts.reduce((s, a) => s + a, 0) / amounts.length;
    const std = Math.sqrt(amounts.reduce((s, a) => s + (a - mean) ** 2, 0) / amounts.length);
    const variation = mean > 0 ? std / mean : 1;
    if (variation > 0.25) continue;

    const last = occurrences[occurrences.length - 1];
    const sinceLast = daysBetween(last.transactionDate, todayStr);
    if (sinceLast > pattern.intervalDays * 1.5 + 3) continue; // da ngung

    const [txType, normalized] = [items[0].type, key.slice(key.indexOf(":") + 1)];
    const categoryId = mostCommon(occurrences.map((tx) => tx.categoryId).filter(Boolean)) ?? null;
    const amount = roundMoney(median(amounts));

    // da co khoan chi co dinh tuong ung -> khong goi y lai
    if (
      txType === "expense" &&
      fixedNames.some(
        (f) =>
          (f.name && (f.name.includes(normalized) || normalized.includes(f.name))) ||
          (categoryId && f.categoryId === categoryId && Math.abs(f.amount - amount) <= amount * 0.15)
      )
    ) {
      continue;
    }

    const confidence = Math.min(
      0.99,
      Math.round((0.4 + Math.min(occurrences.length, 8) * 0.05 + regular * 0.2 + (0.25 - variation) * 0.6) * 100) / 100
    );
    suggestions.push({
      key,
      type: txType,
      name: mostCommon(occurrences.map((tx) => tx.description?.trim()).filter(Boolean)) || normalized,
      categoryId,
      categoryName: occurrences.find((tx) => tx.categoryId === categoryId)?.Category?.name || null,
      walletId: mostCommon(occurrences.map((tx) => tx.walletId)),
      frequency: pattern.frequency,
      customIntervalDays: pattern.frequency === "custom" ? pattern.intervalDays : null,
      frequencyLabel: pattern.label,
      amount,
      lastAmount: Number(last.amount),
      occurrences: occurrences.length,
      firstDate: occurrences[0].transactionDate,
      lastDate: last.transactionDate,
      nextExpectedDate: nextExpected(last.transactionDate, pattern),
      monthlyEstimate: roundMoney((amount * 30) / pattern.intervalDays),
      confidence,
    });
  }

  // gan ten vi de hien thi
  const walletIds = [...new Set(suggestions.map((s) => s.walletId).filter(Boolean))];
  if (walletIds.length) {
    const wallets = await Wallet.findAll({ where: { id: walletIds, userId }, attributes: ["id", "name", "currency", "isActive"] });
    const byId = new Map(wallets.map((w) => [w.id, w]));
    for (const s of suggestions) {
      const w = byId.get(s.walletId);
      s.walletName = w?.name || null;
      s.currency = w?.currency || "VND";
      if (!w?.isActive) s.walletId = null;
    }
  }
  return suggestions.sort((a, b) => b.confidence - a.confidence || b.monthlyEstimate - a.monthlyEstimate);
};

/** Nguoi dung bam "Bo qua" goi y -> luu lai de khong goi y nua */
export const dismissSuggestion = async (userId, key) => {
  await RecurringDismissal.findOrCreate({ where: { userId, key }, defaults: { userId, key } });
  return true;
};
