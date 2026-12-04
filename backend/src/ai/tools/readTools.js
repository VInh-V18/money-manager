/**
 * Tool CHI DOC. Moi truy van deu ep `userId = ctx.userId` o server:
 * model khong the doc du lieu cua user khac du truyen id gi di nua.
 */
import { z } from "zod";
import { Op, fn, col, literal } from "sequelize";
import {
  Transaction,
  Wallet,
  Category,
  FinancialGoal,
  Debt,
  FixedExpense,
} from "../../models/index.js";
import { calculateBudgetsSummary } from "../../services/budgetService.js";
import { summarizeUserBalances } from "../../services/currencyService.js";
import { detectRecurring } from "../../services/recurringService.js";
import { computeNextDueDate, formatDate } from "../../utils/date.js";
import {
  dateArg,
  idArg,
  todayStr,
  shiftDate,
  daysBetween,
  resolveRange,
  n,
  pct,
  capList,
} from "./helpers.js";

const txTypeArg = z.enum(["income", "expense"]);

// ---------------------------------------------------------------- overview
const cashflow = async (userId, from, to) => {
  const rows = await Transaction.findAll({
    attributes: ["type", [fn("SUM", col("baseAmount")), "total"], [fn("COUNT", col("id")), "count"]],
    where: { userId, transactionDate: { [Op.between]: [from, to] } },
    group: ["type"],
    raw: true,
  });
  const out = { income: 0, expense: 0, count: 0 };
  for (const r of rows) {
    out[r.type] = n(r.total);
    out.count += Number(r.count);
  }
  out.net = n(out.income - out.expense);
  return out;
};

const getFinancialOverview = {
  name: "get_financial_overview",
  label: "Xem tổng quan tài chính",
  description:
    "Tổng quan tài chính hiện tại: số dư từng ví, tổng tài sản, thu/chi tháng này và 30 ngày qua, tỉ lệ tiết kiệm, số ngân sách sắp vượt, nợ còn lại, mục tiêu. Gọi đầu tiên khi cần bức tranh chung.",
  parameters: { type: "object", properties: {} },
  schema: z.object({}).passthrough(),
  handler: async ({ userId }) => {
    const today = todayStr();
    const monthStart = today.slice(0, 8) + "01";
    const [wallets, month, last30, budgets, goals, debts] = await Promise.all([
      Wallet.findAll({ where: { userId }, raw: true, order: [["balance", "DESC"]] }),
      cashflow(userId, monthStart, today),
      cashflow(userId, shiftDate(today, -29), today),
      calculateBudgetsSummary(userId),
      FinancialGoal.findAll({ where: { userId, status: "active" }, raw: true }),
      Debt.findAll({ where: { userId, status: { [Op.ne]: "paid" } }, raw: true }),
    ]);
    const counted = wallets.filter((w) => w.isActive !== false && w.isActive !== 0 && !w.excludeFromTotal);
    const totalBalance = n(counted.reduce((s, w) => s + Number(w.balance), 0));
    const avgDailyExpense30 = n(last30.expense / 30);
    return {
      today,
      totalBalance,
      wallets: wallets.map((w) => ({
        id: w.id,
        name: w.name,
        type: w.type,
        balance: n(w.balance),
        currency: w.currency,
        active: Boolean(w.isActive),
        excludedFromTotal: Boolean(w.excludeFromTotal),
      })),
      thisMonth: { ...month, savingRatePercent: pct(month.net, month.income) },
      last30Days: { ...last30, avgDailyExpense: avgDailyExpense30 },
      runwayDays: avgDailyExpense30 > 0 ? Math.floor(totalBalance / avgDailyExpense30) : null,
      budgets: {
        total: budgets.length,
        exceeded: budgets.filter((b) => b.isExceeded).length,
        warning: budgets.filter((b) => !b.isExceeded && b.isWarning).length,
      },
      goals: goals.map((g) => ({
        id: g.id,
        name: g.name,
        progressPercent: pct(g.currentAmount, g.targetAmount),
        remaining: n(g.targetAmount - g.currentAmount),
        targetDate: g.targetDate,
      })),
      debts: {
        iOwe: n(debts.filter((d) => d.type === "owed_by_me").reduce((s, d) => s + (d.amount - d.paidAmount), 0)),
        owedToMe: n(debts.filter((d) => d.type === "owed_to_me").reduce((s, d) => s + (d.amount - d.paidAmount), 0)),
        count: debts.length,
      },
    };
  },
};

// ---------------------------------------------------------- search tx
const searchTransactions = {
  name: "search_transactions",
  label: "Tra cứu giao dịch",
  description:
    "Tìm giao dịch theo khoảng ngày, loại, danh mục, ví, từ khóa (mô tả/ghi chú), khoảng số tiền. Trả về tổng số khớp, tổng tiền và danh sách (tối đa `limit`). Dùng để trả lời 'tôi đã chi gì', 'khoản lớn nhất', 'mua X bao nhiêu lần'.",
  parameters: {
    type: "object",
    properties: {
      fromDate: { type: "string", description: "YYYY-MM-DD, mặc định đầu tháng này" },
      toDate: { type: "string", description: "YYYY-MM-DD, mặc định hôm nay" },
      type: { type: "string", enum: ["income", "expense"] },
      categoryId: { type: "integer" },
      walletId: { type: "integer" },
      keyword: { type: "string", description: "Từ khóa trong mô tả hoặc ghi chú" },
      minAmount: { type: "number" },
      maxAmount: { type: "number" },
      sortBy: { type: "string", enum: ["date", "amount"], description: "Mặc định date (mới nhất trước)" },
      limit: { type: "integer", description: "1-50, mặc định 20" },
    },
  },
  schema: z.object({
    fromDate: dateArg.optional(),
    toDate: dateArg.optional(),
    type: txTypeArg.optional(),
    categoryId: idArg.optional(),
    walletId: idArg.optional(),
    keyword: z.string().trim().max(100).optional(),
    minAmount: z.coerce.number().min(0).optional(),
    maxAmount: z.coerce.number().min(0).optional(),
    sortBy: z.enum(["date", "amount"]).default("date"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
  handler: async ({ userId }, a) => {
    const { from, to } = resolveRange(a.fromDate, a.toDate);
    const where = { userId, transactionDate: { [Op.between]: [from, to] } };
    if (a.type) where.type = a.type;
    if (a.categoryId) where.categoryId = a.categoryId;
    if (a.walletId) where.walletId = a.walletId;
    if (a.minAmount !== undefined || a.maxAmount !== undefined) {
      where.amount = {};
      if (a.minAmount !== undefined) where.amount[Op.gte] = a.minAmount;
      if (a.maxAmount !== undefined) where.amount[Op.lte] = a.maxAmount;
    }
    if (a.keyword) {
      const kw = `%${a.keyword.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where[Op.or] = [{ description: { [Op.like]: kw } }, { note: { [Op.like]: kw } }];
    }

    const [rows, totals] = await Promise.all([
      Transaction.findAll({
        where,
        include: [
          { model: Category, attributes: ["name"] },
          { model: Wallet, attributes: ["name"] },
        ],
        order:
          a.sortBy === "amount"
            ? [["amount", "DESC"], ["transactionDate", "DESC"]]
            : [["transactionDate", "DESC"], ["createdAt", "DESC"]],
        limit: a.limit,
      }),
      Transaction.findAll({
        attributes: ["type", [fn("SUM", col("baseAmount")), "total"], [fn("COUNT", col("id")), "count"]],
        where,
        group: ["type"],
        raw: true,
      }),
    ]);

    const sum = { income: 0, expense: 0 };
    let count = 0;
    for (const t of totals) {
      sum[t.type] = n(t.total);
      count += Number(t.count);
    }
    return {
      range: { from, to },
      matched: count,
      totals: sum,
      returned: rows.length,
      items: rows.map((t) => ({
        id: t.id,
        date: t.transactionDate,
        type: t.type,
        amount: n(t.amount),
        description: t.description,
        note: t.note || undefined,
        category: t.Category?.name || null,
        wallet: t.Wallet?.name || null,
      })),
    };
  },
};

// ------------------------------------------------------- summarize
const GROUPS = {
  category: { expr: col("Category.name"), key: col("Transaction.categoryId"), include: Category },
  wallet: { expr: col("Wallet.name"), key: col("Transaction.walletId"), include: Wallet },
  day: { expr: col("Transaction.transactionDate"), key: col("Transaction.transactionDate") },
  month: {
    expr: fn("DATE_FORMAT", col("Transaction.transactionDate"), "%Y-%m"),
    key: fn("DATE_FORMAT", col("Transaction.transactionDate"), "%Y-%m"),
  },
  weekday: { expr: fn("DAYOFWEEK", col("Transaction.transactionDate")), key: fn("DAYOFWEEK", col("Transaction.transactionDate")) },
};
const WEEKDAYS = ["", "Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];

export const groupTotals = async (userId, { from, to, type, groupBy }) => {
  const g = GROUPS[groupBy];
  const rows = await Transaction.findAll({
    attributes: [
      [g.key, "groupKey"],
      [g.expr, "label"],
      [fn("SUM", col("Transaction.baseAmount")), "total"],
      [fn("COUNT", col("Transaction.id")), "count"],
    ],
    include: g.include ? [{ model: g.include, attributes: [] }] : [],
    where: { userId, type, transactionDate: { [Op.between]: [from, to] } },
    group: g.include ? ["groupKey", "label"] : ["groupKey"],
    order: groupBy === "day" || groupBy === "month" || groupBy === "weekday" ? [[literal("groupKey"), "ASC"]] : [[literal("total"), "DESC"]],
    raw: true,
  });
  return rows.map((r) => ({
    key: r.groupKey,
    label:
      groupBy === "weekday"
        ? WEEKDAYS[Number(r.groupKey)]
        : r.label ?? (groupBy === "category" ? "Chưa phân loại" : String(r.groupKey)),
    total: n(r.total),
    count: Number(r.count),
  }));
};

const summarizeSpending = {
  name: "summarize_spending",
  label: "Thống kê thu chi",
  description:
    "Tổng hợp thu hoặc chi trong khoảng ngày, nhóm theo category | wallet | day | month | weekday. Trả về tổng từng nhóm, số giao dịch và % trên tổng. Dùng cho 'chi gì nhiều nhất', 'mỗi tháng chi bao nhiêu', 'ngày nào trong tuần chi nhiều'.",
  parameters: {
    type: "object",
    properties: {
      fromDate: { type: "string", description: "YYYY-MM-DD" },
      toDate: { type: "string", description: "YYYY-MM-DD" },
      type: { type: "string", enum: ["income", "expense"], description: "Mặc định expense" },
      groupBy: { type: "string", enum: ["category", "wallet", "day", "month", "weekday"] },
    },
    required: ["groupBy"],
  },
  schema: z.object({
    fromDate: dateArg.optional(),
    toDate: dateArg.optional(),
    type: txTypeArg.default("expense"),
    groupBy: z.enum(["category", "wallet", "day", "month", "weekday"]),
  }),
  handler: async ({ userId }, a) => {
    const { from, to } = resolveRange(a.fromDate, a.toDate);
    const groups = await groupTotals(userId, { from, to, type: a.type, groupBy: a.groupBy });
    const grandTotal = n(groups.reduce((s, g) => s + g.total, 0));
    const withShare = groups.map((g) => ({ ...g, sharePercent: pct(g.total, grandTotal) }));
    const { items, truncated } = capList(withShare, 40);
    return {
      range: { from, to, days: daysBetween(from, to) },
      type: a.type,
      groupBy: a.groupBy,
      grandTotal,
      averagePerDay: n(grandTotal / daysBetween(from, to)),
      groups: items,
      truncatedGroups: truncated,
    };
  },
};

// ------------------------------------------------------- compare
const comparePeriods = {
  name: "compare_periods",
  label: "So sánh các kỳ",
  description:
    "So sánh thu hoặc chi giữa kỳ hiện tại và kỳ trước theo từng danh mục. Nếu không truyền kỳ trước, tự lấy khoảng liền trước có cùng độ dài. Dùng cho 'tháng này so với tháng trước', 'chi tăng ở đâu'.",
  parameters: {
    type: "object",
    properties: {
      currentFrom: { type: "string" },
      currentTo: { type: "string" },
      previousFrom: { type: "string" },
      previousTo: { type: "string" },
      type: { type: "string", enum: ["income", "expense"] },
    },
  },
  schema: z.object({
    currentFrom: dateArg.optional(),
    currentTo: dateArg.optional(),
    previousFrom: dateArg.optional(),
    previousTo: dateArg.optional(),
    type: txTypeArg.default("expense"),
  }),
  handler: async ({ userId }, a) => {
    const cur = resolveRange(a.currentFrom, a.currentTo);
    const len = daysBetween(cur.from, cur.to);
    const prev =
      a.previousFrom && a.previousTo
        ? resolveRange(a.previousFrom, a.previousTo)
        : { from: shiftDate(cur.from, -len), to: shiftDate(cur.from, -1) };

    const [c, p] = await Promise.all([
      groupTotals(userId, { ...cur, type: a.type, groupBy: "category" }),
      groupTotals(userId, { ...prev, type: a.type, groupBy: "category" }),
    ]);
    const map = new Map();
    for (const g of c) map.set(g.label, { category: g.label, current: g.total, previous: 0 });
    for (const g of p) {
      const e = map.get(g.label) || { category: g.label, current: 0, previous: 0 };
      e.previous = g.total;
      map.set(g.label, e);
    }
    const rows = [...map.values()]
      .map((r) => ({
        ...r,
        change: n(r.current - r.previous),
        changePercent: r.previous ? pct(r.current - r.previous, r.previous) : null,
      }))
      .sort((x, y) => Math.abs(y.change) - Math.abs(x.change));
    const curTotal = n(c.reduce((s, g) => s + g.total, 0));
    const prevTotal = n(p.reduce((s, g) => s + g.total, 0));
    return {
      type: a.type,
      current: { ...cur, total: curTotal },
      previous: { ...prev, total: prevTotal },
      change: n(curTotal - prevTotal),
      changePercent: prevTotal ? pct(curTotal - prevTotal, prevTotal) : null,
      byCategory: rows.slice(0, 15),
    };
  },
};

// ------------------------------------------------------- budgets / goals / debts
const getBudgets = {
  name: "get_budgets",
  label: "Xem ngân sách",
  description: "Danh sách ngân sách kỳ hiện tại: hạn mức, đã chi, còn lại, % đã dùng, trạng thái vượt/cảnh báo.",
  parameters: { type: "object", properties: {} },
  schema: z.object({}).passthrough(),
  handler: async ({ userId }) => {
    const budgets = await calculateBudgetsSummary(userId);
    return {
      budgets: budgets.map((b) => ({
        id: b.id,
        name: b.name,
        category: b.Category?.name || null,
        period: b.period,
        from: b.periodFrom,
        to: b.periodTo,
        limit: n(b.limit ?? b.amount),
        spent: n(b.spent),
        remaining: n(b.remaining),
        usedPercent: Number(b.usedPercent || 0),
        status: b.isExceeded ? "exceeded" : b.isWarning ? "warning" : "ok",
      })),
    };
  },
};

const getGoalsAndDebts = {
  name: "get_goals_and_debts",
  label: "Xem mục tiêu & nợ",
  description: "Mục tiêu tiết kiệm (tiến độ, còn thiếu, hạn) và các khoản nợ (mình nợ / người khác nợ mình, còn lại, hạn trả).",
  parameters: { type: "object", properties: {} },
  schema: z.object({}).passthrough(),
  handler: async ({ userId }) => {
    const [goals, debts] = await Promise.all([
      FinancialGoal.findAll({ where: { userId }, raw: true }),
      Debt.findAll({ where: { userId }, raw: true }),
    ]);
    const today = todayStr();
    return {
      goals: goals.map((g) => {
        const remaining = n(g.targetAmount - g.currentAmount);
        const daysLeft = g.targetDate ? daysBetween(today, g.targetDate) - 1 : null;
        return {
          id: g.id,
          name: g.name,
          status: g.status,
          target: n(g.targetAmount),
          current: n(g.currentAmount),
          remaining,
          progressPercent: pct(g.currentAmount, g.targetAmount),
          targetDate: g.targetDate,
          daysLeft,
          neededPerDay: daysLeft > 0 && remaining > 0 ? n(remaining / daysLeft) : null,
        };
      }),
      debts: debts.map((d) => ({
        id: d.id,
        person: d.personName,
        direction: d.type === "owed_by_me" ? "tôi nợ" : "người khác nợ tôi",
        type: d.type,
        amount: n(d.amount),
        paid: n(d.paidAmount),
        remaining: n(d.amount - d.paidAmount),
        dueDate: d.dueDate,
        status: d.status,
      })),
    };
  },
};

// ------------------------------------------------------- upcoming & forecast
const expandFixedExpenses = (items, from, to) => {
  const out = [];
  for (const fe of items) {
    if (!fe.isActive) continue;
    const anchor = Number(String(fe.startDate).slice(8, 10)) || null;
    let due = fe.nextDueDate;
    for (let i = 0; i < 400 && due <= to; i += 1) {
      if (fe.endDate && due > fe.endDate) break;
      if (due >= from) out.push({ date: due, name: fe.name, amount: n(fe.amount), walletId: fe.walletId, fixedExpenseId: fe.id, autoDeduct: Boolean(fe.autoDeduct) });
      due = formatDate(computeNextDueDate(due, fe.frequency, fe.customIntervalDays, anchor));
    }
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
};

const getUpcomingBills = {
  name: "get_upcoming_bills",
  label: "Xem khoản sắp đến hạn",
  description: "Các khoản chi cố định và nợ phải trả sẽ đến hạn trong N ngày tới (mặc định 30).",
  parameters: { type: "object", properties: { days: { type: "integer", description: "1-120" } } },
  schema: z.object({ days: z.coerce.number().int().min(1).max(120).default(30) }),
  handler: async ({ userId }, { days }) => {
    const from = todayStr();
    const to = shiftDate(from, days);
    const [fixed, debts] = await Promise.all([
      FixedExpense.findAll({ where: { userId, isActive: true }, raw: true }),
      Debt.findAll({
        where: { userId, type: "owed_by_me", status: { [Op.ne]: "paid" }, dueDate: { [Op.lte]: to } },
        raw: true,
      }),
    ]);
    const bills = expandFixedExpenses(fixed, from, to);
    const debtDue = debts.map((d) => ({ date: d.dueDate, person: d.personName, remaining: n(d.amount - d.paidAmount), overdue: d.dueDate < from }));
    return {
      range: { from, to },
      fixedExpenses: bills,
      fixedTotal: n(bills.reduce((s, b) => s + b.amount, 0)),
      debtsDue: debtDue,
      debtsTotal: n(debtDue.reduce((s, d) => s + d.remaining, 0)),
    };
  },
};

const forecastCashflow = {
  name: "forecast_cashflow",
  label: "Dự báo dòng tiền",
  description:
    "Dự báo số dư trong N ngày tới (7-90) dựa trên: số dư hiện tại, thu/chi biến đổi trung bình 90 ngày qua, các khoản chi cố định và nợ đến hạn. Trả về số dư dự kiến cuối kỳ, điểm thấp nhất và các giả định.",
  parameters: { type: "object", properties: { days: { type: "integer", description: "7-90, mặc định 30" } } },
  schema: z.object({ days: z.coerce.number().int().min(7).max(90).default(30) }),
  handler: async ({ userId }, { days }) => {
    const today = todayStr();
    const histFrom = shiftDate(today, -89);
    const horizonTo = shiftDate(today, days);
    const [wallets, hist, fixed, debts, firstTx] = await Promise.all([
      Wallet.findAll({ where: { userId, isActive: true, excludeFromTotal: false }, raw: true }),
      Transaction.findAll({
        attributes: ["type", [fn("SUM", col("baseAmount")), "total"]],
        where: { userId, transactionDate: { [Op.between]: [histFrom, today] }, fixedExpenseId: null },
        group: ["type"],
        raw: true,
      }),
      FixedExpense.findAll({ where: { userId, isActive: true }, raw: true }),
      Debt.findAll({
        where: { userId, type: "owed_by_me", status: { [Op.ne]: "paid" }, dueDate: { [Op.between]: [today, horizonTo] } },
        raw: true,
      }),
      Transaction.min("transactionDate", { where: { userId } }),
    ]);

    // so ngay lich su thuc co (user moi -> chia it ngay hon, tranh dự báo qua lac quan)
    const histDays = firstTx ? Math.min(90, Math.max(1, daysBetween(firstTx > histFrom ? firstTx : histFrom, today))) : 0;
    const totals = { income: 0, expense: 0 };
    for (const r of hist) totals[r.type] = Number(r.total);
    const avgIncome = histDays ? totals.income / histDays : 0;
    const avgExpense = histDays ? totals.expense / histDays : 0;

    const scheduled = [
      ...expandFixedExpenses(fixed, shiftDate(today, 1), horizonTo).map((b) => ({ date: b.date, amount: b.amount, label: b.name })),
      ...debts.map((d) => ({ date: d.dueDate, amount: n(d.amount - d.paidAmount), label: `Trả nợ ${d.personName}` })),
    ];
    // so du dau ky quy doi ve tien te chinh (vi ngoai te)
    const startBalance = n((await summarizeUserBalances(userId, wallets)).totalBalance);

    let balance = startBalance;
    let lowest = { date: today, balance };
    const checkpoints = [];
    for (let i = 1; i <= days; i += 1) {
      const date = shiftDate(today, i);
      balance += avgIncome - avgExpense;
      for (const s of scheduled) if (s.date === date) balance -= s.amount;
      if (balance < lowest.balance) lowest = { date, balance: n(balance) };
      if (i % 7 === 0 || i === days) checkpoints.push({ date, balance: n(balance) });
    }

    return {
      startBalance,
      horizon: { from: today, to: horizonTo, days },
      projectedEndBalance: n(balance),
      lowestPoint: lowest,
      goesNegative: lowest.balance < 0,
      checkpoints,
      scheduledOutflows: scheduled.sort((x, y) => x.date.localeCompare(y.date)),
      assumptions: {
        historyDaysUsed: histDays,
        avgDailyIncome: n(avgIncome),
        avgDailyVariableExpense: n(avgExpense),
        note:
          histDays < 30
            ? "Lịch sử dưới 30 ngày nên dự báo kém tin cậy."
            : "Thu nhập được chia đều theo ngày; nếu lương nhận 1 lần/tháng, số dư giữa kỳ thực tế sẽ dao động hơn.",
      },
    };
  },
};

// ------------------------------------------------------- anomalies
const normalizeDesc = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const detectAnomalies = {
  name: "detect_anomalies",
  label: "Phát hiện bất thường",
  description:
    "Phát hiện bất thường trong N ngày gần đây (mặc định 30): khoản chi cao bất thường so với lịch sử cùng danh mục, danh mục tăng đột biến so với kỳ trước, giao dịch có vẻ bị nhập trùng.",
  parameters: { type: "object", properties: { days: { type: "integer", description: "7-90" } } },
  schema: z.object({ days: z.coerce.number().int().min(7).max(90).default(30) }),
  handler: async ({ userId }, { days }) => {
    const today = todayStr();
    const from = shiftDate(today, -(days - 1));
    const baseFrom = shiftDate(from, -90);
    const baseTo = shiftDate(from, -1);

    const [recent, baseline] = await Promise.all([
      Transaction.findAll({
        where: { userId, type: "expense", transactionDate: { [Op.between]: [from, today] } },
        include: [{ model: Category, attributes: ["name"] }],
        order: [["transactionDate", "ASC"]],
      }),
      Transaction.findAll({
        attributes: ["categoryId", "baseAmount"],
        where: { userId, type: "expense", transactionDate: { [Op.between]: [baseFrom, baseTo] }, baseAmount: { [Op.ne]: null } },
        raw: true,
      }),
    ]);

    // thong ke baseline theo danh muc
    const stats = new Map();
    for (const t of baseline) {
      const k = t.categoryId ?? 0;
      const s = stats.get(k) || { sum: 0, sq: 0, count: 0 };
      const a = Number(t.baseAmount);
      s.sum += a;
      s.sq += a * a;
      s.count += 1;
      stats.set(k, s);
    }
    const unusual = [];
    for (const t of recent) {
      const s = stats.get(t.categoryId ?? 0);
      if (!s || s.count < 5) continue;
      const mean = s.sum / s.count;
      const std = Math.sqrt(Math.max(0, s.sq / s.count - mean * mean));
      const threshold = Math.max(mean + 2.5 * std, mean * 2.5);
      // so sanh theo tien te chinh (vi ngoai te da quy doi)
      const value = t.baseAmount === null ? null : Number(t.baseAmount);
      if (value !== null && value > threshold) {
        unusual.push({
          id: t.id,
          date: t.transactionDate,
          amount: n(t.amount),
          description: t.description,
          category: t.Category?.name || "Chưa phân loại",
          categoryAverage: n(mean),
          timesAverage: Math.round((value / mean) * 10) / 10,
        });
      }
    }

    // danh muc tang dot bien so voi ky truoc cung do dai
    const prevFrom = shiftDate(from, -days);
    const [cur, prev] = await Promise.all([
      groupTotals(userId, { from, to: today, type: "expense", groupBy: "category" }),
      groupTotals(userId, { from: prevFrom, to: baseTo, type: "expense", groupBy: "category" }),
    ]);
    const prevMap = new Map(prev.map((g) => [g.label, g.total]));
    const spikes = cur
      .map((g) => ({ category: g.label, current: g.total, previous: n(prevMap.get(g.label) || 0) }))
      .filter((g) => g.current - g.previous >= 200_000 && (g.previous === 0 || g.current / g.previous >= 1.5))
      .map((g) => ({ ...g, changePercent: g.previous ? pct(g.current - g.previous, g.previous) : null }))
      .sort((x, y) => y.current - y.previous - (x.current - x.previous));

    // nghi trung: cung so tien + cung mo ta, cach nhau <= 1 ngay
    const duplicates = [];
    const seen = new Map();
    for (const t of recent) {
      const key = `${t.walletId}|${n(t.amount)}|${normalizeDesc(t.description)}`;
      const prevTx = seen.get(key);
      if (prevTx && daysBetween(prevTx.transactionDate, t.transactionDate) <= 2) {
        duplicates.push({
          ids: [prevTx.id, t.id],
          amount: n(t.amount),
          description: t.description,
          dates: [prevTx.transactionDate, t.transactionDate],
        });
      }
      seen.set(key, t);
    }

    return {
      range: { from, to: today },
      unusualTransactions: unusual.sort((x, y) => y.timesAverage - x.timesAverage).slice(0, 10),
      categorySpikes: spikes.slice(0, 8),
      possibleDuplicates: duplicates.slice(0, 10),
      note: baseline.length < 20 ? "Dữ liệu lịch sử ít, kết quả chỉ mang tính tham khảo." : undefined,
    };
  },
};

// ------------------------------------------------------- khoan lap lai
const findRecurring = {
  name: "find_recurring_payments",
  label: "Tìm khoản lặp lại",
  description:
    "Phát hiện các khoản chi (hoặc thu) lặp lại đều đặn trong lịch sử (vd Netflix, tiền nhà, lương) mà CHƯA được thiết lập thành khoản chi cố định. Trả về tên, số tiền thường gặp, chu kỳ, lần kế tiếp dự kiến, độ tin cậy và 'key' để đề xuất tạo khoản chi cố định.",
  parameters: { type: "object", properties: { type: { type: "string", enum: ["expense", "income"] } } },
  schema: z.object({ type: z.enum(["expense", "income"]).default("expense") }),
  handler: async ({ userId }, { type }) => {
    const items = await detectRecurring(userId, { type });
    return {
      count: items.length,
      ...capList(
        items.map((s) => ({
          key: s.key,
          name: s.name,
          amount: s.amount,
          currency: s.currency,
          frequency: s.frequencyLabel,
          occurrences: s.occurrences,
          lastDate: s.lastDate,
          nextExpectedDate: s.nextExpectedDate,
          monthlyEstimate: s.monthlyEstimate,
          walletId: s.walletId,
          walletName: s.walletName,
          categoryName: s.categoryName,
          confidence: s.confidence,
        })),
        15
      ),
    };
  },
};

export const readTools = [
  getFinancialOverview,
  searchTransactions,
  summarizeSpending,
  comparePeriods,
  getBudgets,
  getGoalsAndDebts,
  getUpcomingBills,
  forecastCashflow,
  detectAnomalies,
  findRecurring,
];
