import { asyncHandler } from "../utils/asyncHandler.js";
import { ok, created } from "../utils/response.js";
import { notFoundError, forbiddenError, badRequest } from "../utils/errors.js";
import { FinancialGoal } from "../models/index.js";
import { createNotification } from "../services/notificationService.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { toCents, fromCents } from "../utils/money.js";

const enrichGoal = (g) => {
  const target = Number(g.targetAmount);
  const current = Number(g.currentAmount);
  const remaining = target - current;
  const progress = target > 0 ? (current / target) * 100 : 0;
  let daysLeft = null;
  let suggestedDaily = null;
  if (g.targetDate) {
    daysLeft = Math.max(
      0,
      Math.ceil((new Date(g.targetDate) - new Date()) / (1000 * 60 * 60 * 24))
    );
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

export const createGoal = asyncHandler(async (req, res) => {
  const g = await FinancialGoal.create({ ...req.body, userId: req.user.id });
  return created(res, { goal: enrichGoal(g) }, "Tạo mục tiêu thành công");
});

export const updateGoal = asyncHandler(async (req, res) => {
  const g = await FinancialGoal.findByPk(req.params.id);
  if (!g) throw notFoundError();
  if (g.userId !== req.user.id) throw forbiddenError();
  await g.update(req.body);
  return ok(res, { goal: enrichGoal(g) }, "Cập nhật thành công");
});

export const deleteGoal = asyncHandler(async (req, res) => {
  const g = await FinancialGoal.findByPk(req.params.id);
  if (!g) throw notFoundError();
  if (g.userId !== req.user.id) throw forbiddenError();
  await g.destroy();
  return ok(res, null, "Đã xóa mục tiêu");
});

const lockOwnGoal = async (id, userId, dbTx) => {
  const g = await FinancialGoal.findByPk(id, { transaction: dbTx, lock: dbTx.LOCK.UPDATE });
  if (!g) throw notFoundError();
  if (g.userId !== userId) throw forbiddenError();
  return g;
};

export const addToGoal = asyncHandler(async (req, res) => {
  const goal = await withTransaction(async (dbTx) => {
    const g = await lockOwnGoal(req.params.id, req.user.id, dbTx);
    if (g.status !== "active") {
      throw badRequest("Mục tiêu đã hoàn tất hoặc đã hủy");
    }

    const targetCents = toCents(g.targetAmount);
    const oldCents = toCents(g.currentAmount);
    const newCents = oldCents + toCents(req.body.amount);
    const pct = (cents) => (targetCents > 0 ? (cents / targetCents) * 100 : 0);
    const oldProgress = pct(oldCents);
    const newProgress = pct(newCents);

    const data = { currentAmount: fromCents(newCents) };
    if (newCents >= targetCents) data.status = "completed";
    await g.update(data, { transaction: dbTx });

    if (data.status === "completed") {
      await createNotification(
        req.user.id,
        {
          type: "goal_progress",
          severity: "info",
          title: "Mục tiêu đã hoàn thành",
          message: `Bạn đã hoàn thành mục tiêu "${g.name}".`,
          relatedEntity: { entityType: "goal", entityId: g.id },
        },
        dbTx
      );
    } else {
      const milestone = [75, 50, 25].find((value) => oldProgress < value && newProgress >= value);
      if (milestone) {
        await createNotification(
          req.user.id,
          {
            type: "goal_progress",
            severity: "info",
            title: "Tiến độ mục tiêu",
            message: `Mục tiêu "${g.name}" đã đạt ${milestone}%.`,
            relatedEntity: { entityType: "goal", entityId: g.id },
          },
          dbTx
        );
      }
    }
    return g;
  });
  return ok(res, { goal: enrichGoal(goal) }, "Đã cập nhật tiền tiết kiệm");
});

export const withdrawFromGoal = asyncHandler(async (req, res) => {
  const goal = await withTransaction(async (dbTx) => {
    const g = await lockOwnGoal(req.params.id, req.user.id, dbTx);
    if (g.status === "cancelled") {
      throw badRequest("Mục tiêu đã hủy");
    }

    const amountCents = toCents(req.body.amount);
    const currentCents = toCents(g.currentAmount);
    if (amountCents > currentCents) {
      throw badRequest("Số tiền rút vượt quá số tiền hiện có trong mục tiêu");
    }

    const remainingCents = currentCents - amountCents;
    const data = { currentAmount: fromCents(remainingCents) };
    if (g.status === "completed" && remainingCents < toCents(g.targetAmount)) {
      data.status = "active";
    }
    await g.update(data, { transaction: dbTx });
    return g;
  });

  return ok(res, { goal: enrichGoal(goal) }, "Đã rút tiền khỏi mục tiêu");
});
