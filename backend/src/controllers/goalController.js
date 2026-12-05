/**
 * Xu ly request /api/goals: muc tieu tiet kiem (CRUD, nap / rut tien). Nap / rut co the tru / cong vi
 * nen nam o services/goalService.js (dung chung voi tro ly AI).
 */

import { asyncHandler } from "../utils/asyncHandler.js";
import { assertOwnedWallet, findOwnedOrThrow } from "../services/ownershipService.js";
import { ok, created } from "../utils/response.js";
import { FinancialGoal } from "../models/index.js";
import { contributeToGoal, withdrawFromGoalBalance } from "../services/goalService.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { daysBetween, today } from "../utils/date.js";

/** Them so lieu tinh san cho frontend: % hoan thanh, con thieu, so ngay con lai, nen de danh moi ngay */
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

/** GET /api/goals: Danh sach muc tieu */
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

/** GET /api/goals/:id: Chi tiet muc tieu */
export const getGoal = asyncHandler(async (req, res) => {
  const g = await findOwnedOrThrow(FinancialGoal, req.params.id, req.user.id);
  return ok(res, { goal: enrichGoal(g) });
});

/** Trang thai suy ra tu so tien khi client khong chi dinh */
const deriveGoalStatus = (current, data) => {
  if (data.status) return data.status;
  const target = Number(data.targetAmount ?? current?.targetAmount);
  const amount = Number(data.currentAmount ?? current?.currentAmount ?? 0);
  const status = current?.status ?? "active";
  // Da huy / tam dung thi giu nguyen; du tien -> hoan thanh; sua lai thieu tien -> quay ve dang thuc hien
  if (["cancelled", "paused"].includes(status)) return status;
  if (target > 0 && amount >= target) return "completed";
  if (status === "completed") return "active";
  return status;
};

/** POST /api/goals: Tao muc tieu */
export const createGoal = asyncHandler(async (req, res) => {
  await assertOwnedWallet(req.user.id, req.body.walletId);
  const g = await FinancialGoal.create({
    ...req.body,
    userId: req.user.id,
    status: deriveGoalStatus(null, req.body),
  });
  return created(res, { goal: enrichGoal(g) }, "Tạo mục tiêu thành công");
});

/** PUT /api/goals/:id: Sua muc tieu */
export const updateGoal = asyncHandler(async (req, res) => {
  const g = await findOwnedOrThrow(FinancialGoal, req.params.id, req.user.id);
  await assertOwnedWallet(req.user.id, req.body.walletId);
  await g.update({ ...req.body, status: deriveGoalStatus(g, req.body) });
  return ok(res, { goal: enrichGoal(g) }, "Cập nhật thành công");
});

/** DELETE /api/goals/:id: Xoa muc tieu */
export const deleteGoal = asyncHandler(async (req, res) => {
  const g = await findOwnedOrThrow(FinancialGoal, req.params.id, req.user.id);
  await g.destroy();
  return ok(res, null, "Đã xóa mục tiêu");
});

/** POST /api/goals/:id/add: Nap tien vao muc tieu */
export const addToGoal = asyncHandler(async (req, res) => {
  const goal = await withTransaction((dbTx) =>
    contributeToGoal(req.user.id, req.params.id, req.body.amount, dbTx)
  );
  return ok(res, { goal: enrichGoal(goal) }, "Đã cập nhật tiền tiết kiệm");
});

/** POST /api/goals/:id/withdraw: Rut tien khoi muc tieu */
export const withdrawFromGoal = asyncHandler(async (req, res) => {
  const goal = await withTransaction((dbTx) =>
    withdrawFromGoalBalance(req.user.id, req.params.id, req.body.amount, dbTx)
  );
  return ok(res, { goal: enrichGoal(goal) }, "Đã rút tiền khỏi mục tiêu");
});
