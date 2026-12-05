import { asyncHandler } from "../utils/asyncHandler.js";
import { assertOwnedCategory, findOwnedOrThrow } from "../services/ownershipService.js";
import { ok, created } from "../utils/response.js";
import { badRequest } from "../utils/errors.js";
import { Budget, Category, Transaction } from "../models/index.js";
import { Op, col, fn } from "sequelize";
import { formatDate, today } from "../utils/date.js";
import {
  calculateBudgetSpent,
  calculateBudgetsSummary,
} from "../services/budgetService.js";

export const listBudgets = asyncHandler(async (req, res) => {
  const items = await calculateBudgetsSummary(req.user.id);
  return ok(res, { budgets: items });
});

export const getBudgetSummary = asyncHandler(async (req, res) => {
  const items = await calculateBudgetsSummary(req.user.id);
  const totalLimit = items.reduce((s, b) => s + Number(b.limit), 0);
  const totalSpent = items.reduce((s, b) => s + Number(b.spent), 0);
  const exceeded = items.filter((b) => b.isExceeded).length;
  const warning = items.filter((b) => b.isWarning && !b.isExceeded).length;
  return ok(res, {
    totalLimit,
    totalSpent,
    totalRemaining: totalLimit - totalSpent,
    count: items.length,
    exceeded,
    warning,
    items,
  });
});

export const suggestBudgets = asyncHandler(async (req, res) => {
  // thang truoc theo gio ung dung (toISOString la UTC -> lui 1 ngay o mui gio +7)
  const now = today();
  const fromDate = formatDate(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const toDate = formatDate(new Date(now.getFullYear(), now.getMonth(), 0));

  const rows = await Transaction.findAll({
    where: {
      userId: req.user.id,
      type: "expense",
      categoryId: { [Op.ne]: null },
      transactionDate: { [Op.between]: [fromDate, toDate] },
    },
    attributes: ["categoryId", [fn("SUM", col("baseAmount")), "spent"], [fn("COUNT", col("id")), "count"]],
    group: ["categoryId"],
    order: [[fn("SUM", col("baseAmount")), "DESC"]],
    limit: 8,
    raw: true,
  });

  const categoryIds = rows.map((row) => row.categoryId).filter(Boolean);
  const categories = await Category.findAll({
    where: { userId: req.user.id, id: { [Op.in]: categoryIds } },
    attributes: ["id", "name", "icon", "color", "type"],
    raw: true,
  });
  const categoryById = new Map(categories.map((category) => [category.id, category]));

  const items = rows.map((row) => {
    const spent = Number(row.spent) || 0;
    return {
      categoryId: row.categoryId,
      category: categoryById.get(row.categoryId) || null,
      spent,
      count: Number(row.count) || 0,
      suggestedAmount: Math.max(50000, Math.round((spent * 0.9) / 10000) * 10000),
      reason: "Dựa trên chi tiêu tháng trước, giảm khoảng 10% để tăng tiết kiệm.",
    };
  });

  return ok(res, { items, range: { from: fromDate, to: toDate } });
});

export const getBudget = asyncHandler(async (req, res) => {
  const b = await findOwnedOrThrow(Budget, req.params.id, req.user.id, { notFound: "Không tìm thấy ngân sách", include: [{ model: Category }] });
  const calc = await calculateBudgetSpent(b);
  return ok(res, { budget: { ...b.toJSON(), ...calc } });
});

const assertBudgetDates = (startDate, endDate, period) => {
  if (period === "custom" && !endDate) throw badRequest("Ngân sách tùy chỉnh cần có ngày kết thúc");
  if (endDate && startDate && endDate < startDate) throw badRequest("Ngày kết thúc phải sau ngày bắt đầu");
};

export const createBudget = asyncHandler(async (req, res) => {
  await assertOwnedCategory(req.user.id, req.body.categoryId, { type: "expense" });
  assertBudgetDates(req.body.startDate, req.body.endDate, req.body.period);
  const b = await Budget.create({ ...req.body, userId: req.user.id });
  return created(res, { budget: b }, "Tạo ngân sách thành công");
});

export const updateBudget = asyncHandler(async (req, res) => {
  const b = await findOwnedOrThrow(Budget, req.params.id, req.user.id, { notFound: "Không tìm thấy ngân sách" });
  await assertOwnedCategory(req.user.id, req.body.categoryId, { type: "expense" });
  assertBudgetDates(req.body.startDate ?? b.startDate, req.body.endDate !== undefined ? req.body.endDate : b.endDate, req.body.period ?? b.period);
  await b.update(req.body);
  return ok(res, { budget: b }, "Cập nhật ngân sách thành công");
});

export const deleteBudget = asyncHandler(async (req, res) => {
  const b = await findOwnedOrThrow(Budget, req.params.id, req.user.id, { notFound: "Không tìm thấy ngân sách" });
  await b.destroy();
  return ok(res, null, "Đã xóa ngân sách");
});
