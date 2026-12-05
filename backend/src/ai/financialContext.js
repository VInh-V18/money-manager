/** Anh chup tai chinh tong hop cho AI (va man hinh AI): so du, dong tien, top danh muc, ngan sach, muc tieu, no */
import { col, fn, literal, Op } from "sequelize";
import { Category, Debt, FinancialGoal, FixedExpense, Transaction, Wallet } from "../models/index.js";
import { addDays, daysBetween, endOfMonth, formatDate, startOfMonth, today } from "../utils/date.js";
import { calculateBudgetsSummary } from "../services/budgetService.js";
import { summarizeUserBalances } from "../services/currencyService.js";
import { toBool } from "../utils/flags.js";

/** DECIMAL tu MySQL (chuoi) / null -> so */
const toNumber = (value) => Number(value || 0);
/** So tien lam tron ve so nguyen (du cho tong hop gui AI) */
const money = (value) => Math.round(toNumber(value));
/** Phan tram lam tron; total = 0 -> 0 */
const percent = (part, total) => {
  const n = toNumber(total);
  if (!n) return 0;
  return Math.round((toNumber(part) / n) * 100);
};

/** So ngay tu hom nay toi `date` (am = da qua); khong co ngay -> null */
const daysUntil = (date) => (date ? daysBetween(today(), date) : null);

/** 12 cap (loai, danh muc) co tong tien lon nhat trong khoang ngay */
const summarizeByCategory = async (userId, fromDate, toDate) => {
  const rows = await Transaction.findAll({
    attributes: [
      "type",
      [col("Category.name"), "categoryName"],
      [fn("SUM", col("Transaction.baseAmount")), "total"],
      [fn("COUNT", col("Transaction.id")), "count"],
    ],
    include: [{ model: Category, attributes: [] }],
    where: {
      userId,
      transactionDate: { [Op.between]: [fromDate, toDate] },
    },
    group: ["Transaction.type", "Category.id", "Category.name"],
    order: [[literal("total"), "DESC"]],
    raw: true,
    limit: 12,
  });

  return rows.map((row) => ({
    type: row.type,
    category: row.categoryName || "Không có danh mục",
    total: money(row.total),
    count: Number(row.count || 0),
  }));
};

/** Tong thu, tong chi, so giao dich va dong tien rong trong khoang ngay */
const summarizeCashflow = async (userId, fromDate, toDate) => {
  const rows = await Transaction.findAll({
    attributes: ["type", [fn("SUM", col("baseAmount")), "total"], [fn("COUNT", col("id")), "count"]],
    where: {
      userId,
      transactionDate: { [Op.between]: [fromDate, toDate] },
    },
    group: ["type"],
    raw: true,
  });

  const result = { income: 0, expense: 0, transactionCount: 0 };
  rows.forEach((row) => {
    result[row.type] = money(row.total);
    result.transactionCount += Number(row.count || 0);
  });
  result.net = result.income - result.expense;
  return result;
};

/**
 * Anh chup tai chinh day du (GET /api/ai/context, cung la du lieu nen cho AI): so du, dong tien 30/90 ngay,
 * ngan sach, muc tieu, no, chi phi co dinh, giao dich gan day va cac "tin hieu" rui ro.
 */
export const getFinancialContext = async (userId) => {
  const end = formatDate(today());
  const start30 = formatDate(addDays(today(), -29));
  const start90 = formatDate(addDays(today(), -89));

  const [wallets, categories, budgets, goals, debts, fixedExpenses, recentTransactions] =
    await Promise.all([
      Wallet.findAll({
        where: { userId },
        attributes: ["id", "name", "type", "balance", "currency", "isActive", "excludeFromTotal"],
        order: [["balance", "DESC"]],
        raw: true,
      }),
      Category.findAll({
        where: { userId },
        attributes: ["id", "name", "type", "parentId"],
        raw: true,
      }),
      calculateBudgetsSummary(userId),
      FinancialGoal.findAll({
        where: { userId },
        attributes: ["id", "name", "targetAmount", "currentAmount", "targetDate", "status"],
        raw: true,
      }),
      Debt.findAll({
        where: { userId },
        attributes: ["id", "personName", "type", "amount", "paidAmount", "dueDate", "status"],
        raw: true,
      }),
      FixedExpense.findAll({
        where: { userId },
        attributes: ["id", "name", "amount", "frequency", "nextDueDate", "isActive"],
        raw: true,
      }),
      Transaction.findAll({
        where: { userId },
        include: [
          { model: Category, attributes: ["name", "type"] },
          { model: Wallet, attributes: ["name"] },
        ],
        attributes: ["id", "type", "amount", "description", "transactionDate", "transactionTime"],
        order: [["transactionDate", "DESC"], ["createdAt", "DESC"]],
        limit: 30,
      }),
    ]);

  const [cashflow30, cashflow90, categoryBreakdown30] = await Promise.all([
    summarizeCashflow(userId, start30, end),
    summarizeCashflow(userId, start90, end),
    summarizeByCategory(userId, start30, end),
  ]);

  const normalizedWallets = wallets.map((wallet) => ({
    ...wallet,
    balance: money(wallet.balance),
    isActive: toBool(wallet.isActive, true),
    excludeFromTotal: toBool(wallet.excludeFromTotal),
  }));
  const normalizedFixedExpenses = fixedExpenses.map((item) => ({
    ...item,
    amount: money(item.amount),
    isActive: toBool(item.isActive, true),
  }));

  // vi dang hoat dong, khong excludeFromTotal; vi ngoai te quy doi ve tien te chinh
  const { totalBalance, balancesByCurrency, baseCurrency } = await summarizeUserBalances(userId, normalizedWallets);
  const activeWallets = normalizedWallets.filter((wallet) => wallet.isActive);
  const spend30 = cashflow30.expense;
  const avgDailySpend30 = spend30 ? Math.round(spend30 / 30) : 0;
  const runwayDays = avgDailySpend30 ? Math.floor(totalBalance / avgDailySpend30) : null;
  const monthlyFixedExpenseEstimate = normalizedFixedExpenses.reduce((sum, item) => {
    const { amount } = item;
    if (!item.isActive) return sum;
    if (item.frequency === "weekly") return sum + amount * 4;
    if (item.frequency === "yearly") return sum + Math.round(amount / 12);
    if (item.frequency === "daily") return sum + amount * 30;
    return sum + amount;
  }, 0);

  const budgetRisks = budgets
    .filter((budget) => budget.isExceeded || budget.isWarning || Number(budget.usedPercent || 0) >= 75)
    .slice(0, 6)
    .map((budget) => ({
      id: budget.id,
      name: budget.name,
      usedPercent: Number(budget.usedPercent || 0),
      remaining: money(budget.remaining),
      spent: money(budget.spent),
      amount: money(budget.amount),
      status: budget.isExceeded ? "exceeded" : budget.isWarning ? "warning" : "watch",
    }));

  const debtRisks = debts
    .map((debt) => ({
      id: debt.id,
      personName: debt.personName,
      type: debt.type,
      remaining: money(debt.amount) - money(debt.paidAmount),
      dueDate: debt.dueDate,
      daysUntilDue: daysUntil(debt.dueDate),
      status: debt.status,
    }))
    .filter((debt) => debt.remaining > 0)
    .sort((a, b) => (a.daysUntilDue ?? 9999) - (b.daysUntilDue ?? 9999))
    .slice(0, 6);

  const topExpenseCategories30 = categoryBreakdown30
    .filter((item) => item.type === "expense")
    .slice(0, 5)
    .map((item) => ({ ...item, shareOfExpense: percent(item.total, spend30) }));

  return {
    generatedAt: new Date().toISOString(),
    range: { last30Days: { from: start30, to: end }, last90Days: { from: start90, to: end } },
    totals: {
      baseCurrency,
      totalBalance,
      balancesByCurrency,
      cashflow30,
      cashflow90,
      savingRate30: percent(cashflow30.net, cashflow30.income),
      avgDailySpend30,
      runwayDays,
      monthlyFixedExpenseEstimate,
      activeWalletCount: activeWallets.length,
    },
    wallets: normalizedWallets,
    categories,
    budgets: budgets.map((budget) => ({
      id: budget.id,
      name: budget.name,
      period: budget.period,
      category: budget.Category?.name || null,
      amount: money(budget.amount),
      spent: money(budget.spent),
      remaining: money(budget.remaining),
      usedPercent: Number(budget.usedPercent || 0),
      isExceeded: Boolean(budget.isExceeded),
      isWarning: Boolean(budget.isWarning),
      periodFrom: budget.periodFrom,
      periodTo: budget.periodTo,
    })),
    goals: goals.map((goal) => ({
      ...goal,
      targetAmount: money(goal.targetAmount),
      currentAmount: money(goal.currentAmount),
      remaining: money(goal.targetAmount) - money(goal.currentAmount),
    })),
    debts: debts.map((debt) => ({
      ...debt,
      amount: money(debt.amount),
      paidAmount: money(debt.paidAmount),
      remaining: money(debt.amount) - money(debt.paidAmount),
    })),
    fixedExpenses: normalizedFixedExpenses,
    categoryBreakdown30,
    aiSignals: {
      topExpenseCategories30,
      budgetRisks,
      debtRisks,
      negativeWallets: activeWallets.filter((wallet) => wallet.balance < 0),
      lowBalanceWallets: activeWallets
        .filter((wallet) => wallet.balance >= 0 && wallet.balance < avgDailySpend30 * 3)
        .slice(0, 5),
    },
    recentTransactions: recentTransactions.map((tx) => ({
      id: tx.id,
      type: tx.type,
      amount: money(tx.amount),
      description: tx.description,
      date: tx.transactionDate,
      time: tx.transactionTime,
      category: tx.Category?.name || null,
      wallet: tx.Wallet?.name || null,
    })),
  };
};

/** Tong chi trong khoang ngay (mac dinh thang nay) */
export const getSpendingTotal = async (userId, { fromDate, toDate } = {}) => {
  const from = fromDate || formatDate(startOfMonth());
  const to = toDate || formatDate(endOfMonth());
  const rows = await Transaction.findAll({
    attributes: [
      [fn("SUM", col("baseAmount")), "total"],
      [fn("COUNT", col("id")), "count"],
    ],
    where: {
      userId,
      type: "expense",
      transactionDate: { [Op.between]: [from, to] },
    },
    raw: true,
  });
  return {
    fromDate: from,
    toDate: to,
    total: money(rows[0]?.total),
    count: Number(rows[0]?.count || 0),
  };
};
