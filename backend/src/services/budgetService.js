/**
 * Ngan sach: tinh da chi / con lai theo ky (gom ca danh muc con), canh bao khi sap vuot / da vuot,
 * chan giao dich vuot ngan sach "nghiem ngat", chuyen phan du sang ky sau (rollover).
 */

import { Op, fn, col } from "sequelize";
import { Budget, Transaction, Category } from "../models/index.js";
import { logger } from "../utils/logger.js";
import {
  startOfMonth,
  endOfMonth,
  startOfWeek,
  formatDate,
  addDays,
  parseDateOnly,
  today,
} from "../utils/date.js";
import { badRequest } from "../utils/errors.js";
import { toCents, fromCents, formatMoney } from "../utils/money.js";

/**
 * Danh muc + toan bo danh muc con chau (an toan voi vong cha-con du lieu cu).
 * @returns {Promise<Map<number, number[]>>} categoryId -> [chinh no, ...con chau]
 */
export const loadCategoryDescendants = async (userId, { transaction } = {}) => {
  const rows = await Category.findAll({
    where: { userId },
    attributes: ["id", "parentId"],
    raw: true,
    paranoid: false,
    transaction,
  });
  const children = new Map();
  for (const r of rows) {
    if (r.parentId == null) continue;
    if (!children.has(r.parentId)) children.set(r.parentId, []);
    children.get(r.parentId).push(r.id);
  }
  const result = new Map();
  for (const r of rows) {
    const seen = new Set([r.id]);
    const stack = [r.id];
    while (stack.length) {
      for (const child of children.get(stack.pop()) || []) {
        if (!seen.has(child)) {
          seen.add(child);
          stack.push(child);
        }
      }
    }
    result.set(r.id, [...seen]);
  }
  return result;
};

/** Danh sach id danh muc ma ngan sach bao trum: chinh no + moi danh muc con chau */
const categoryScope = (descendants, categoryId) => descendants.get(Number(categoryId)) || [Number(categoryId)];

/**
 * Tinh khoang thoi gian cua budget dua tren period + startDate
 */
export const getBudgetPeriodRange = (budget, refDate = new Date()) => {
  const period = budget.period;
  const ref = new Date(refDate);

  switch (period) {
    case "daily": {
      const d = formatDate(ref);
      return { from: d, to: d };
    }
    case "weekly": {
      const start = startOfWeek(ref);
      return { from: formatDate(start), to: formatDate(addDays(start, 6)) };
    }
    case "monthly": {
      return {
        from: formatDate(startOfMonth(ref)),
        to: formatDate(endOfMonth(ref)),
      };
    }
    case "yearly": {
      const y = ref.getFullYear();
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    }
    case "custom": {
      return {
        from: budget.startDate,
        to: budget.endDate || formatDate(ref),
      };
    }
    default:
      return {
        from: formatDate(startOfMonth(ref)),
        to: formatDate(endOfMonth(ref)),
      };
  }
};

/**
 * Tinh tong da chi cho 1 budget trong khoang period hien tai
 * Neu rolloverEnabled = true, effective limit = amount + rolloverAmount (khoan du tu ky truoc)
 */
export const calculateBudgetSpent = async (budget) => {
  const { from, to } = getBudgetPeriodRange(budget);

  const where = {
    userId: budget.userId,
    type: "expense",
    transactionDate: { [Op.between]: [from, to] },
  };
  if (budget.categoryId) {
    const descendants = await loadCategoryDescendants(budget.userId);
    where.categoryId = { [Op.in]: categoryScope(descendants, budget.categoryId) };
  }

  const result = await Transaction.findOne({
    where,
    attributes: [[fn("SUM", col("baseAmount")), "totalSpent"]],
    raw: true,
  });
  const spent = Number(result?.totalSpent || 0);
  const baseLimit = Number(budget.amount);
  const rollover = budget.rolloverEnabled ? Math.max(0, Number(budget.rolloverAmount || 0)) : 0;
  const limit = baseLimit + rollover;
  const remaining = limit - spent;
  const usedPercent = limit > 0 ? (spent / limit) * 100 : 0;

  return {
    spent,
    limit,
    baseLimit,
    rolloverAmount: rollover,
    remaining,
    usedPercent: Math.round(usedPercent * 100) / 100,
    isExceeded: spent > limit,
    isWarning: usedPercent >= budget.warnThreshold,
    periodFrom: from,
    periodTo: to,
  };
};

/**
 * Rollover: vao NGAY DAU cua moi ky (tuan/thang/nam), tinh phan du cua ky truoc
 * va luu vao rolloverAmount. Cron chay MOI NGAY (truoc day chi ngay 1 hang thang
 * nen ngan sach tuan khong bao gio duoc rollover).
 * Idempotent: rolloverAppliedFor = ngay bat dau ky da xu ly.
 */
export const performBudgetRollover = async (userId = null, refDate = today()) => {
  const where = { isActive: true, rolloverEnabled: true, period: ["weekly", "monthly", "yearly"] };
  if (userId) where.userId = userId;

  const budgets = await Budget.findAll({ where });
  const descendantsByUser = new Map();
  let processedCount = 0;

  for (const budget of budgets) {
    try {
      const ref = parseDateOnly(refDate);
      const { from: curFrom } = getBudgetPeriodRange(budget, ref);
      if (curFrom !== formatDate(ref)) continue; // chi xu ly vao ngay dau ky
      if (budget.rolloverAppliedFor === curFrom) continue; // da xu ly ky nay
      if (budget.startDate && budget.startDate > curFrom) continue;

      const prevRef = addDays(ref, -1); // ngay cuoi ky truoc
      const { from: prevFrom, to: prevTo } = getBudgetPeriodRange(budget, prevRef);

      const spentWhere = {
        userId: budget.userId,
        type: "expense",
        transactionDate: { [Op.between]: [prevFrom, prevTo] },
      };
      if (budget.categoryId) {
        if (!descendantsByUser.has(budget.userId)) {
          descendantsByUser.set(budget.userId, await loadCategoryDescendants(budget.userId));
        }
        spentWhere.categoryId = { [Op.in]: categoryScope(descendantsByUser.get(budget.userId), budget.categoryId) };
      }

      const prevSpent = Number((await Transaction.sum("baseAmount", { where: spentWhere })) || 0);
      const prevEffectiveLimit = Number(budget.amount) + Math.max(0, Number(budget.rolloverAmount || 0));
      const carryover = fromCents(Math.max(0, toCents(prevEffectiveLimit) - toCents(prevSpent)));

      await budget.update({ rolloverAmount: carryover, rolloverAppliedFor: curFrom });
      processedCount++;
    } catch (err) {
      logger.error(`[BudgetRollover] Lỗi budget id=${budget.id}:`, err);
    }
  }

  return { processedCount };
};

/**
 * Che do nghiem ngat: chan khoan chi lam vuot ngan sach strictMode dang hieu luc.
 * Khoa dong budget (FOR UPDATE) -> 2 khoan chi dong thoi khong cung lot qua.
 * @param data { categoryId, amount, transactionDate, excludeTransactionId? }
 */
export const assertStrictBudgets = async (userId, data, dbTx) => {
  const txDate = data.transactionDate || formatDate(today());
  const budgets = await Budget.findAll({
    where: { userId, isActive: true, strictMode: true },
    transaction: dbTx,
    lock: dbTx?.LOCK.UPDATE,
  });
  if (!budgets.length) return;

  const descendants = await loadCategoryDescendants(userId, { transaction: dbTx });
  for (const budget of budgets) {
    if (budget.startDate && txDate < budget.startDate) continue;
    if (budget.endDate && txDate > budget.endDate) continue;
    let scope = null;
    if (budget.categoryId) {
      scope = categoryScope(descendants, budget.categoryId);
      if (!data.categoryId || !scope.includes(Number(data.categoryId))) continue;
    }
    const { from, to } = getBudgetPeriodRange(budget, parseDateOnly(txDate));
    if (txDate < from || txDate > to) continue;

    // Doc CO KHOA (LOCK IN SHARE MODE): luon thay du lieu da commit moi nhat.
    // Doc thuong dung snapshot chup tu dau transaction -> 2 khoan chi dong thoi cung lot qua.
    const replacements = { userId, from, to, scope: scope || [0], exclude: data.excludeTransactionId || 0 };
    const [[row]] = await Transaction.sequelize.query(
      `SELECT COALESCE(SUM(baseAmount), 0) AS spent FROM transactions
       WHERE userId = :userId AND type = 'expense' AND deletedAt IS NULL
         AND transactionDate BETWEEN :from AND :to
         ${scope ? "AND categoryId IN (:scope)" : ""}
         AND id <> :exclude
       LOCK IN SHARE MODE`,
      { replacements, transaction: dbTx }
    );
    const spent = Number(row?.spent || 0);
    const limit = Number(budget.amount) + (budget.rolloverEnabled ? Math.max(0, Number(budget.rolloverAmount || 0)) : 0);
    // so sanh theo tien te chinh: khoan chi tu vi ngoai te da quy doi (baseAmount)
    const spendCents = toCents(data.baseAmount ?? data.amount);
    if (toCents(spent) + spendCents > toCents(limit)) {
      const remaining = fromCents(Math.max(0, toCents(limit) - toCents(spent)));
      throw badRequest(
        `Vượt ngân sách "${budget.name}" (chế độ nghiêm ngặt): còn ${formatMoney(remaining)}, khoản chi ${formatMoney(fromCents(spendCents))}`
      );
    }
  }
};

/**
 * Tinh cho nhieu budget cung luc — batch query thay vi N+1
 *
 * Thuat toan:
 * 1. Load tat ca budget (1 query)
 * 2. Nhom budget theo khoang thoi gian (from|to) — budget cung period share 1 query
 * 3. Voi moi khoang thoi gian duy nhat: 1 query GROUP BY categoryId lay tong chi tieu
 * 4. Map ket qua tro lai tung budget
 *
 * Ket qua: O(ranges) queries thay vi O(N) queries (N = so budget)
 */
export const calculateBudgetsSummary = async (userId) => {
  const budgets = await Budget.findAll({
    where: { userId, isActive: true },
    include: [{ model: Category, attributes: ["id", "name", "icon", "color"] }],
  });

  if (budgets.length === 0) return [];
  const descendants = await loadCategoryDescendants(userId);

  // Buoc 2: nhom budget theo khoang thoi gian
  const rangeMap = new Map(); // key "from|to" -> { from, to, entries[] }
  for (const b of budgets) {
    const { from, to } = getBudgetPeriodRange(b);
    const key = `${from}|${to}`;
    if (!rangeMap.has(key)) rangeMap.set(key, { from, to, entries: [] });
    rangeMap.get(key).entries.push({ budget: b, from, to });
  }

  // Buoc 3: voi moi khoang thoi gian, fetch chi tieu theo categoryId
  const spentMap = new Map(); // budgetId -> { spent, from, to }

  await Promise.all(
    [...rangeMap.values()].map(async ({ from, to, entries }) => {
      const rows = await Transaction.findAll({
        where: {
          userId,
          type: "expense",
          transactionDate: { [Op.between]: [from, to] },
        },
        attributes: [
          "categoryId",
          [fn("SUM", col("baseAmount")), "totalSpent"],
        ],
        group: ["categoryId"],
        raw: true,
      });

      // catId -> spent, totalAllExpenses cho budget khong co categoryId
      const catSpent = new Map();
      let totalAllExpenses = 0;
      for (const r of rows) {
        const amt = Number(r.totalSpent || 0);
        if (r.categoryId !== null) catSpent.set(r.categoryId, amt);
        totalAllExpenses += amt;
      }

      for (const { budget } of entries) {
        const spent = budget.categoryId != null
          ? categoryScope(descendants, budget.categoryId).reduce((sum, id) => sum + (catSpent.get(id) || 0), 0)
          : totalAllExpenses;
        spentMap.set(budget.id, { spent, from, to });
      }
    })
  );

  // Buoc 4: map ket qua
  return budgets.map((b) => {
    const { spent = 0, from, to } = spentMap.get(b.id) || {};
    const baseLimit = Number(b.amount);
    const rollover = b.rolloverEnabled ? Math.max(0, Number(b.rolloverAmount || 0)) : 0;
    const limit = baseLimit + rollover;
    const remaining = limit - spent;
    const usedPercent = limit > 0 ? (spent / limit) * 100 : 0;
    return {
      ...b.toJSON(),
      spent,
      limit,
      baseLimit,
      rolloverAmount: rollover,
      remaining,
      usedPercent: Math.round(usedPercent * 100) / 100,
      isExceeded: spent > limit,
      isWarning: usedPercent >= b.warnThreshold,
      periodFrom: from,
      periodTo: to,
    };
  });
};
