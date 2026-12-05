/**
 * So lieu bao cao: tong quan dashboard, bao cao theo khoang ngay (tong thu chi, theo danh muc, khoan chi lon),
 * thong ke theo ngay / tuan, so sanh thang, du bao cuoi thang, diem "suc khoe tai chinh".
 * Moi tong tien dung cot baseAmount (da quy doi ve tien te chinh nen cong duoc vi khac loai tien).
 */

import { Op, fn, col, literal } from "sequelize";
import {
  Transaction,
  Wallet,
  Category,
  Debt,
} from "../models/index.js";
import { calculateBudgetsSummary } from "./budgetService.js";
import { summarizeUserBalances } from "./currencyService.js";
import {
  formatDate,
  startOfMonth,
  endOfMonth,
  addDays,
  today,
  parseDateOnly,
} from "../utils/date.js";

/** Tong tien (quy doi tien te chinh) cua 1 loai thu / chi trong khoang ngay */
const sumWhere = async (userId, type, fromDate, toDate) => {
  const r = await Transaction.findOne({
    where: {
      userId,
      type,
      transactionDate: { [Op.between]: [fromDate, toDate] },
    },
    attributes: [[fn("SUM", col("baseAmount")), "total"]],
    raw: true,
  });
  return Number(r?.total || 0);
};

/**
 * Dieu kien loc giao dich cho bao cao: khoang ngay + (tuy chon) vi, danh muc, loai thu / chi.
 * Chi nhan id so nguyen duong va loai hop le (gia tri la tu query string bi bo qua).
 */
const buildTransactionWhere = (userId, fromDate, toDate, opts = {}) => {
  const where = {
    userId,
    transactionDate: { [Op.between]: [fromDate, toDate] },
  };
  const walletId = Number(opts.walletId);
  const categoryId = Number(opts.categoryId);
  if (Number.isInteger(walletId) && walletId > 0) where.walletId = walletId;
  if (Number.isInteger(categoryId) && categoryId > 0) where.categoryId = categoryId;
  if (["income", "expense"].includes(opts.type)) where.type = opts.type;
  return where;
};

/**
 * Diem suc khoe tai chinh 0-100: bat dau 100, tru diem cho tung dau hieu xau (khong co thu nhap, chi > thu,
 * so du am, vi duoi nguong, ngan sach vuot, no qua han...). Tra ve diem, muc do va toi da 4 goi y.
 */
const getFinancialHealth = async (userId, summary) => {
  const [wallets, budgets, overdueDebts] = await Promise.all([
    Wallet.findAll({ where: { userId, isActive: true } }),
    calculateBudgetsSummary(userId),
    Debt.count({ where: { userId, status: "overdue" } }),
  ]);

  const activeWallets = wallets.filter((wallet) => !wallet.excludeFromTotal);
  const { totalBalance } = await summarizeUserBalances(userId, activeWallets);
  const lowWallets = activeWallets.filter((wallet) => {
    const threshold = Number(wallet.lowBalanceThreshold || 0);
    return threshold > 0 && Number(wallet.balance) <= threshold;
  }).length;
  const negativeWallets = activeWallets.filter((wallet) => Number(wallet.balance) < 0).length;
  const exceededBudgets = budgets.filter((budget) => budget.isExceeded).length;
  const warningBudgets = budgets.filter((budget) => budget.isWarning && !budget.isExceeded).length;

  const deductions = [];
  if (summary.income <= 0) deductions.push({ key: "no_income", points: 15, message: "Chưa có thu nhập trong khoảng này" });
  if (summary.savingRate < 0) deductions.push({ key: "negative_saving", points: 25, message: "Chi tiêu đang cao hơn thu nhập" });
  else if (summary.savingRate < 10) deductions.push({ key: "low_saving", points: 12, message: "Tỉ lệ tiết kiệm dưới 10%" });
  if (totalBalance < 0) deductions.push({ key: "negative_balance", points: 20, message: "Tổng số dư ví đang âm" });
  if (negativeWallets > 0) deductions.push({ key: "negative_wallets", points: Math.min(15, negativeWallets * 5), message: `${negativeWallets} ví đang âm số dư` });
  if (lowWallets > 0) deductions.push({ key: "low_wallets", points: Math.min(12, lowWallets * 4), message: `${lowWallets} ví dưới ngưỡng an toàn` });
  if (exceededBudgets > 0) deductions.push({ key: "exceeded_budgets", points: Math.min(20, exceededBudgets * 10), message: `${exceededBudgets} ngân sách đã vượt` });
  if (warningBudgets > 0) deductions.push({ key: "warning_budgets", points: Math.min(10, warningBudgets * 4), message: `${warningBudgets} ngân sách gần vượt` });
  if (overdueDebts > 0) deductions.push({ key: "overdue_debts", points: Math.min(18, overdueDebts * 9), message: `${overdueDebts} khoản nợ quá hạn` });

  const score = Math.max(0, 100 - deductions.reduce((sum, item) => sum + item.points, 0));
  // Muc: >= 80 tot, >= 60 kha, >= 40 can chu y, con lai rui ro
  const level = score >= 80 ? "good" : score >= 60 ? "fair" : score >= 40 ? "watch" : "risk";
  const suggestions = deductions.slice(0, 4).map((item) => item.message);

  return {
    score,
    level,
    totalBalance,
    savingRate: summary.savingRate,
    exceededBudgets,
    warningBudgets,
    overdueDebts,
    lowWallets,
    negativeWallets,
    suggestions,
  };
};

/**
 * Du lieu tong hop cho dashboard
 */
export const getOverview = async (userId) => {
  const todayStr = formatDate(today());
  const monthFrom = formatDate(startOfMonth());
  const monthTo = formatDate(endOfMonth());

  const [
    wallets,
    todayIncome,
    todayExpense,
    monthIncome,
    monthExpense,
    recentTx,
  ] = await Promise.all([
    Wallet.findAll({ where: { userId, isActive: true } }),
    sumWhere(userId, "income", todayStr, todayStr),
    sumWhere(userId, "expense", todayStr, todayStr),
    sumWhere(userId, "income", monthFrom, monthTo),
    sumWhere(userId, "expense", monthFrom, monthTo),
    Transaction.findAll({
      where: { userId },
      order: [
        ["transactionDate", "DESC"],
        ["createdAt", "DESC"],
      ],
      limit: 10,
      include: [
        { model: Wallet, attributes: ["id", "name", "icon", "color"] },
        { model: Category, attributes: ["id", "name", "icon", "color"] },
      ],
    }),
  ]);

  const { totalBalance, baseCurrency, balancesByCurrency, unconverted, ratesAsOf } = await summarizeUserBalances(userId, wallets);

  // Con lai trong thang va ti le tiet kiem (% thu nhap chua tieu)
  const monthNet = monthIncome - monthExpense;
  const savingRate = monthIncome > 0 ? (monthNet / monthIncome) * 100 : 0;

  // ngay con lai trong thang -> goi y muc chi toi da/ngay
  const daysLeft = Math.max(
    1,
    Math.ceil((endOfMonth() - new Date()) / (1000 * 60 * 60 * 24))
  );

  const summary = {
    income: monthIncome,
    expense: monthExpense,
    net: monthNet,
    savingRate: Math.round(savingRate * 100) / 100,
  };

  const financialHealth = await getFinancialHealth(userId, summary);

  return {
    totalBalance,
    baseCurrency,
    balancesByCurrency,
    unconvertedCurrencies: unconverted,
    ratesAsOf,
    todayIncome,
    todayExpense,
    monthIncome,
    monthExpense,
    monthNet,
    savingRate: summary.savingRate,
    daysLeftInMonth: daysLeft,
    suggestedDailySpend: monthNet > 0 ? Math.round(monthNet / daysLeft) : 0,  // chi toi da / ngay de het thang khong am
    financialHealth,
    recentTransactions: recentTx,
  };
};

/**
 * Bao cao theo khoang thoi gian
 */
export const getReportByRange = async (userId, fromDate, toDate, opts = {}) => {
  const where = buildTransactionWhere(userId, fromDate, toDate, opts);

  // tong thu chi
  const totals = await Transaction.findAll({
    where,
    attributes: [
      "type",
      [fn("SUM", col("baseAmount")), "total"],
      [fn("COUNT", col("id")), "count"],
    ],
    group: ["type"],
    raw: true,
  });

  // Tach ket qua GROUP BY type thanh tong thu / tong chi va so giao dich moi loai
  let income = 0,
    expense = 0,
    incomeCount = 0,
    expenseCount = 0;
  totals.forEach((t) => {
    if (t.type === "income") {
      income = Number(t.total);
      incomeCount = Number(t.count);
    } else {
      expense = Number(t.total);
      expenseCount = Number(t.count);
    }
  });

  // theo danh muc
  const byCategory = await Transaction.findAll({
    where,
    attributes: [
      "categoryId",
      "type",
      [fn("SUM", col("baseAmount")), "total"],
      [fn("COUNT", col("Transaction.id")), "count"],
    ],
    group: ["categoryId", "type", "Category.id", "Category.name", "Category.icon", "Category.color"],
    include: [
      {
        model: Category,
        attributes: ["id", "name", "icon", "color"],
      },
    ],
    order: [[literal("total"), "DESC"]],
    raw: false,
  });

  // top 5 giao dich lon nhat
  const topTx = await Transaction.findAll({
    where: { ...where, type: "expense" },
    // xep theo so tien quy doi (vi ngoai te khong lan at vi VND)
    order: [["baseAmount", "DESC"]],
    limit: 5,
    include: [
      { model: Wallet, attributes: ["id", "name"] },
      { model: Category, attributes: ["id", "name", "icon", "color"] },
    ],
  });

  const summary = {
    income,
    expense,
    net: income - expense,
    incomeCount,
    expenseCount,
    savingRate: income > 0 ? Math.round(((income - expense) / income) * 10000) / 100 : 0,
  };

  return {
    range: { from: fromDate, to: toDate },
    summary,
    financialHealth: await getFinancialHealth(userId, summary),
    byCategory: byCategory.map((row) => ({
      categoryId: row.categoryId,
      type: row.type,
      total: Number(row.get("total")),
      count: Number(row.get("count")),
      category: row.Category,
    })),
    topTransactions: topTx,
  };
};

/**
 * Thong ke theo ngay trong khoang (cho line/bar chart)
 */
export const getDailyStats = async (userId, fromDate, toDate, opts = {}) => {
  const rows = await Transaction.findAll({
    where: buildTransactionWhere(userId, fromDate, toDate, opts),
    attributes: [
      "transactionDate",
      "type",
      [fn("SUM", col("baseAmount")), "total"],
    ],
    group: ["transactionDate", "type"],
    order: [["transactionDate", "ASC"]],
    raw: true,
  });

  // build map: date -> { income, expense }
  const map = {};
  rows.forEach((r) => {
    const d = r.transactionDate;
    if (!map[d]) map[d] = { date: d, income: 0, expense: 0 };
    map[d][r.type] = Number(r.total);
  });

  // fill mang ngay (de chart khong bi gap)
  const result = [];
  let cur = parseDateOnly(fromDate);
  const end = parseDateOnly(toDate);
  while (cur <= end) {
    const d = formatDate(cur);
    result.push(map[d] || { date: d, income: 0, expense: 0 });
    cur = addDays(cur, 1);
  }
  return result;
};

/** Thong ke theo tuan (thu 2 - CN): gom tu so lieu theo ngay */
export const getWeeklyStats = async (userId, fromDate, toDate, opts = {}) => {
  const daily = await getDailyStats(userId, fromDate, toDate, opts);
  const weeks = new Map();
  for (const item of daily) {
    const date = parseDateOnly(item.date);
    // tuan bat dau thu 2: CN (getDay=0) thuoc tuan da bat dau 6 ngay truoc
    const weekStart = addDays(date, -((date.getDay() + 6) % 7));
    const key = formatDate(weekStart);
    if (!weeks.has(key)) {
      weeks.set(key, {
        weekStart: key,
        weekEnd: formatDate(addDays(weekStart, 6)),
        income: 0,
        expense: 0,
        net: 0,
      });
    }
    const row = weeks.get(key);
    row.income += item.income;
    row.expense += item.expense;
    row.net = row.income - row.expense;
  }
  return Array.from(weeks.values());
};

/**
 * So sanh thang nay vs thang truoc
 */
export const getMonthlyComparison = async (userId) => {
  const now = new Date();
  const thisFrom = formatDate(startOfMonth(now));
  const thisTo = formatDate(endOfMonth(now));
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastFrom = formatDate(startOfMonth(lastMonth));
  const lastTo = formatDate(endOfMonth(lastMonth));

  const [thisIncome, thisExpense, lastIncome, lastExpense] = await Promise.all([
    sumWhere(userId, "income", thisFrom, thisTo),
    sumWhere(userId, "expense", thisFrom, thisTo),
    sumWhere(userId, "income", lastFrom, lastTo),
    sumWhere(userId, "expense", lastFrom, lastTo),
  ]);

  // % thay doi; thang truoc bang 0 thi coi tang 100% (neu thang nay co phat sinh)
  const pct = (cur, prev) =>
    prev === 0 ? (cur > 0 ? 100 : 0) : Math.round(((cur - prev) / prev) * 10000) / 100;

  return {
    current: { income: thisIncome, expense: thisExpense, range: { from: thisFrom, to: thisTo } },
    previous: { income: lastIncome, expense: lastExpense, range: { from: lastFrom, to: lastTo } },
    change: {
      income: pct(thisIncome, lastIncome),
      expense: pct(thisExpense, lastExpense),
    },
  };
};

/**
 * Du bao cuoi thang dua tren toc do chi tieu trung binh
 */
export const getForecast = async (userId) => {
  const monthFrom = formatDate(startOfMonth());
  const todayStr = formatDate(today());

  // Dem theo ngay lich (truoc day endOfMonth la 23:59:59.999 -> ceil + 1 ra 32 ngay
  // voi thang 31 ngay, lam du bao chi tieu cuoi thang bi thoi phong).
  const dayPassed = today().getDate();
  const totalDaysInMonth = endOfMonth().getDate();
  const daysLeft = totalDaysInMonth - dayPassed;

  const expense = await sumWhere(userId, "expense", monthFrom, todayStr);
  const income = await sumWhere(userId, "income", monthFrom, todayStr);

  // Du bao: chi trung binh moi ngay da qua x so ngay con lai + da chi
  const avgDailyExpense = expense / dayPassed;
  const projectedMonthExpense = expense + avgDailyExpense * daysLeft;

  return {
    monthExpenseSoFar: expense,
    monthIncomeSoFar: income,
    avgDailyExpense: Math.round(avgDailyExpense),
    daysPassed: dayPassed,
    daysLeft: Math.max(0, daysLeft),
    projectedMonthExpense: Math.round(projectedMonthExpense),
    projectedRemainingByMonthEnd: Math.round(income - projectedMonthExpense),
  };
};
