import { asyncHandler } from "../utils/asyncHandler.js";
import { assertOwnedWallet } from "../services/ownershipService.js";
import { ok, created } from "../utils/response.js";
import { notFoundError, forbiddenError, badRequest } from "../utils/errors.js";
import { FinancialGoal } from "../models/index.js";
import { contributeToGoal, withdrawFromGoalBalance } from "../services/goalService.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { daysBetween, today } from "../utils/date.js";

const enrichGoal = (g) => {
  const target = Number(g.targetAmount);
  const current = Number(g.currentAmount);
  const remaining = target - current;
  const progress = target > 0 ? (current / target) * 100 : 0;
  let daysLeft = null;
  let suggestedDaily = null;
  if (g.targetDate) {
    daysLeft = Math.max(0, daysBetween(today(), g.targetDate) ?? 0);
    if (daysLeft > 0 && remaining > 0) {
      suggestedDaily = Math.ceil(remaining / daysLeft);
    }
  }
  return {
    ...g.toJSON(),
    progress: Math.round(progress * 100) / 100,
    remaining,
    daysLeft,
    suggestedDaily,
  };
};

export const listGoals = asyncHandler(async (req, res) => {
  const goals = await FinancialGoal.findAll({
    where: { userId: req.user.id },
    order: [
      ["status", "ASC"],
      ["targetDate", "ASC"],
    ],
  });
  return ok(res, { items: goals.map(enrichGoal) });
});

export const getGoal = asyncHandler(async (req, res) => {
  const g = await FinancialGoal.findByPk(req.params.id);
  if (!g) throw notFoundError();
  if (g.userId !== req.user.id) throw forbiddenError();
  return ok(res, { goal: enrichGoal(g) });
});

/** Trang thai suy ra tu so tien khi client khong chi dinh */
const deriveGoalStatus = (current, data) => {
  if (data.status) return data.status;
  const target = Number(data.targetAmount ?? current?.targetAmount);
  const amount = Number(data.currentAmount ?? current?.currentAmount ?? 0);
  const status = current?.status ?? "active";
  if (["cancelled", "paused"].includes(status)) return status;
  if (target > 0 && amount >= target) return "completed";
  if (status === "completed") return "active";
  return status;
};

export const createGoal = asyncHandler(async (req, res) => {
  await assertOwnedWallet(req.user.id, req.body.walletId);
  const g = await FinancialGoal.create({
    ...req.body,
    userId: req.user.id,
    status: deriveGoalStatus(null, req.body),
  });
  return created(res, { goal: enrichGoal(g) }, "Tạo mục tiêu thành công");
});

export const updateGoal = asyncHandler(async (req, res) => {
  const g = await FinancialGoal.findByPk(req.params.id);
  if (!g) throw notFoundError();
  if (g.userId !== req.user.id) throw forbiddenError();
  await assertOwnedWallet(req.user.id, req.body.walletId);
  await g.update({ ...req.body, status: deriveGoalStatus(g, req.body) });
  return ok(res, { goal: enrichGoal(g) }, "Cập nhật thành công");
});

export const deleteGoal = asyncHandler(async (req, res) => {
  const g = await FinancialGoal.findByPk(req.params.id);
  if (!g) throw notFoundError();
  if (g.userId !== req.user.id) throw forbiddenError();
  await g.destroy();
  return ok(res, null, "Đã xóa mục tiêu");
});

export const addToGoal = asyncHandler(async (req, res) => {
  const goal = await withTransaction((dbTx) =>
    contributeToGoal(req.user.id, req.params.id, req.body.amount, dbTx)
  );
  return ok(res, { goal: enrichGoal(goal) }, "Đã cập nhật tiền tiết kiệm");
});

export const withdrawFromGoal = asyncHandler(async (req, res) => {
  const goal = await withTransaction((dbTx) =>
    withdrawFromGoalBalance(req.user.id, req.params.id, req.body.amount, dbTx)
  );
  return ok(res, { goal: enrichGoal(goal) }, "Đã rút tiền khỏi mục tiêu");
});
