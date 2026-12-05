/**
 * Du bao dong tien N ngay toi (7-90): bat dau tu tong so du hien tai, tru / cong cac khoan co lich
 * (chi phi co dinh, no den han) va muc chi tieu trung binh hang ngay; tra ve so du tung ngay,
 * diem thap nhat va ngay co the bi am.
 */

import { Op } from "sequelize";
import { Debt, FixedExpense, Transaction, Wallet } from "../models/index.js";
import { addDays, computeNextDueDate, formatDate, parseDateOnly, today } from "../utils/date.js";
import { fromCents, toCents } from "../utils/money.js";
import { getRateTable, getUserBaseCurrency, convertWithRates, summarizeBalancesConverted } from "./currencyService.js";
import { detectRecurring, normalizeDescription } from "./recurringService.js";

/**
 * Du bao dong tien N ngay toi (theo tien te chinh):
 *   so du hien tai
 *   + cac khoan CO LICH: chi co dinh (tu tru hoac nhac), no phai tra, thu/chi lap lai
 *     phat hien tu lich su (luong, tien nha... chua khai bao)
 *   + phan "bien doi" binh quan ngay 90 ngay qua (da loai cac khoan co lich o tren)
 * Tra ve duong so du tung ngay, diem thap nhat, ngay bat dau am, canh bao tung vi.
 */

const shift = (dateStr, days) => formatDate(addDays(parseDateOnly(dateStr), days));
/** Ngay trong thang cua chuoi "YYYY-MM-DD" */
const dayOfMonth = (dateStr) => Number(String(dateStr).slice(8, 10)) || null;

/** Cac ky den han cua chi co dinh trong [from, to] */
export const expandFixedExpenses = (items, from, to) => {
  const out = [];
  for (const fe of items) {
    if (!fe.isActive) continue;
    let due = fe.nextDueDate;
    for (let i = 0; i < 400 && due <= to; i += 1) {
      if (fe.endDate && due > fe.endDate) break;
      if (due >= from) {
        out.push({
          date: due,
          name: fe.name,
          amount: Number(fe.amount),
          walletId: fe.walletId,
          fixedExpenseId: fe.id,
          autoDeduct: Boolean(fe.autoDeduct),
        });
      }
      due = formatDate(computeNextDueDate(due, fe.frequency, fe.customIntervalDays, dayOfMonth(fe.startDate)));
    }
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
};

/** Ky tiep theo cua khoan lap lai phat hien tu lich su */
const expandRecurring = (suggestion, from, to) => {
  const out = [];
  let due = suggestion.nextExpectedDate;
  // lan du kien da qua ma chua thay -> coi nhu se den som (hom nay + 1)
  if (due < from) due = from;
  for (let i = 0; i < 60 && due <= to; i += 1) {
    out.push(due);
    if (suggestion.frequency === "monthly") {
      const d = parseDateOnly(due);
      const day = dayOfMonth(suggestion.lastDate) || d.getDate();
      const next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
      next.setDate(Math.min(day, new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
      due = formatDate(next);
    } else {
      due = shift(due, suggestion.customIntervalDays || 7);
    }
  }
  return out;
};

/**
 * @param {number} userId
 * @param {{ days?: number }} [options] 7-90
 */
export const forecastCashflow = async (userId, { days = 60 } = {}) => {
  const horizon = Math.min(90, Math.max(7, Math.round(days)));
  const todayStr = formatDate(today());
  const horizonTo = shift(todayStr, horizon);
  const histFrom = shift(todayStr, -89);

  const [baseCurrency, { rates, asOf }, wallets, fixed, debts, incomeRecurring, expenseRecurring, firstTx] = await Promise.all([
    getUserBaseCurrency(userId),
    getRateTable(),
    Wallet.findAll({ where: { userId, isActive: true }, raw: true }),
    FixedExpense.findAll({ where: { userId, isActive: true }, raw: true }),
    Debt.findAll({
      where: { userId, type: "owed_by_me", status: { [Op.ne]: "paid" }, dueDate: { [Op.between]: [todayStr, horizonTo] } },
      raw: true,
    }),
    detectRecurring(userId, { type: "income" }),
    detectRecurring(userId, { type: "expense" }),
    Transaction.min("transactionDate", { where: { userId } }),
  ]);
  const walletById = new Map(wallets.map((w) => [w.id, w]));
  // Quy doi so tien cua 1 vi ve tien te chinh (null neu chua co ty gia)
  const toBase = (amount, walletId) => {
    const currency = walletById.get(walletId)?.currency || baseCurrency;
    return convertWithRates(rates, amount, currency, baseCurrency)?.amount ?? null;
  };

  // ---- cac khoan co lich (theo tien te chinh)
  const events = [];
  for (const item of expandFixedExpenses(fixed, shift(todayStr, 1), horizonTo)) {
    const amount = toBase(item.amount, item.walletId);
    if (amount === null) continue;
    events.push({ date: item.date, amount: -amount, label: item.name, kind: "fixed", walletId: item.walletId, autoDeduct: item.autoDeduct, original: item.amount });
  }
  for (const d of debts) {
    const remaining = Number(d.amount) - Number(d.paidAmount || 0);
    if (remaining > 0) events.push({ date: d.dueDate, amount: -remaining, label: `Trả nợ ${d.personName}`, kind: "debt" });
  }
  const recurringKeys = new Set();
  for (const s of incomeRecurring) {
    recurringKeys.add(s.key);
    const amount = s.walletId ? toBase(s.amount, s.walletId) : s.amount;
    if (amount === null) continue;
    for (const date of expandRecurring(s, shift(todayStr, 1), horizonTo)) {
      events.push({ date, amount, label: s.name, kind: "recurring_income", confidence: s.confidence, walletId: s.walletId, original: s.amount });
    }
  }
  for (const s of expenseRecurring) {
    recurringKeys.add(s.key);
    const amount = s.walletId ? toBase(s.amount, s.walletId) : s.amount;
    if (amount === null) continue;
    for (const date of expandRecurring(s, shift(todayStr, 1), horizonTo)) {
      events.push({ date, amount: -amount, label: s.name, kind: "recurring_expense", confidence: s.confidence, walletId: s.walletId, original: s.amount });
    }
  }
  // cung ngay: tien vao truoc tien ra (luong ve roi moi tru hoa don)
  events.sort((x, y) => x.date.localeCompare(y.date) || y.amount - x.amount);

  // ---- phan bien doi binh quan (loai khoan co lich / lap lai / dieu chinh doi soat)
  const hist = await Transaction.findAll({
    where: { userId, transactionDate: { [Op.between]: [histFrom, todayStr] }, fixedExpenseId: null, baseAmount: { [Op.ne]: null } },
    attributes: ["type", "baseAmount", "description", "metadata"],
    raw: true,
  });
  const totals = { income: 0, expense: 0 };
  for (const tx of hist) {
    const meta = typeof tx.metadata === "string" ? JSON.parse(tx.metadata || "null") : tx.metadata;
    if (meta?.reconciliationId) continue;
    if (recurringKeys.has(`${tx.type}:${normalizeDescription(tx.description)}`)) continue;
    totals[tx.type] += Number(tx.baseAmount);
  }
  const histDays = firstTx ? Math.min(90, Math.max(1, Math.round((parseDateOnly(todayStr) - parseDateOnly(firstTx > histFrom ? firstTx : histFrom)) / 86_400_000) + 1)) : 0;
  const avgIncome = histDays ? totals.income / histDays : 0;
  const avgExpense = histDays ? totals.expense / histDays : 0;

  // ---- mo phong tung ngay
  const summary = summarizeBalancesConverted(wallets, { baseCurrency, rates });
  const startBalance = summary.totalBalance;
  let balanceCents = toCents(startBalance);
  const dailyNetCents = Math.round((avgIncome - avgExpense) * 100);
  const points = [];
  let lowest = { date: todayStr, balance: startBalance };
  let goesNegativeOn = startBalance < 0 ? todayStr : null;
  let cursor = 0;
  for (let i = 1; i <= horizon; i += 1) {
    const date = shift(todayStr, i);
    balanceCents += dailyNetCents;
    const dayEvents = [];
    while (cursor < events.length && events[cursor].date <= date) {
      balanceCents += toCents(events[cursor].amount);
      dayEvents.push(events[cursor]);
      cursor += 1;
    }
    const balance = fromCents(balanceCents);
    points.push({ date, balance, events: dayEvents.map((e) => ({ label: e.label, amount: e.amount, kind: e.kind })) });
    if (balance < lowest.balance) lowest = { date, balance };
    if (!goesNegativeOn && balance < 0) goesNegativeOn = date;
  }

  // ---- canh bao tung vi: so du rieng tung vi theo cac khoan co lich gan voi vi do
  // (thu/chi lap lai, chi co dinh); khoan TU TRU lam vi am -> canh bao
  const walletWarnings = [];
  const perWallet = new Map(wallets.map((w) => [w.id, toCents(w.balance)]));
  for (const e of events) {
    if (!e.walletId || !perWallet.has(e.walletId) || e.original === undefined) continue;
    const sign = e.amount >= 0 ? 1 : -1;
    const after = perWallet.get(e.walletId) + sign * toCents(e.original);
    perWallet.set(e.walletId, after);
    if (e.kind === "fixed" && e.autoDeduct && after < 0) {
      const w = walletById.get(e.walletId);
      walletWarnings.push({
        walletId: w.id,
        walletName: w.name,
        date: e.date,
        label: e.label,
        shortfall: fromCents(-after),
        currency: w.currency || baseCurrency,
      });
      perWallet.set(e.walletId, 0); // chi canh bao lan dau thieu cho moi vi
    }
  }

  return {
    baseCurrency,
    ratesAsOf: asOf,
    unconvertedCurrencies: summary.unconverted,
    horizon: { from: todayStr, to: horizonTo, days: horizon },
    startBalance,
    endBalance: fromCents(balanceCents),
    lowest,
    goesNegativeOn,
    points,
    scheduled: events.map((e) => ({ date: e.date, label: e.label, amount: e.amount, kind: e.kind })),
    walletWarnings: walletWarnings.filter((w, i, arr) => arr.findIndex((x) => x.walletId === w.walletId) === i),
    assumptions: {
      historyDaysUsed: histDays,
      avgDailyVariableIncome: Math.round(avgIncome * 100) / 100,
      avgDailyVariableExpense: Math.round(avgExpense * 100) / 100,
      recurringIncomes: incomeRecurring.map((s) => ({ name: s.name, amount: s.amount, frequency: s.frequencyLabel })),
      recurringExpenses: expenseRecurring.map((s) => ({ name: s.name, amount: s.amount, frequency: s.frequencyLabel })),
      reliability: histDays >= 60 ? "good" : histDays >= 30 ? "fair" : "low",
    },
  };
};
