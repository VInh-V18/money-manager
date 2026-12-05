/**
 * Nap / rut tien muc tieu tiet kiem (dung chung cho API va tro ly AI). Khoa dong muc tieu trong transaction
 * de 2 lan nap dong thoi khong ghi de nhau; bao thong bao khi dat moc 25 / 50 / 75% va khi hoan thanh.
 */

import { FinancialGoal } from "../models/index.js";
import { badRequest, notFoundError, forbiddenError } from "../utils/errors.js";
import { toCents, fromCents } from "../utils/money.js";
import { createNotification } from "./notificationService.js";

/** Doc va khoa (FOR UPDATE) muc tieu cua chinh nguoi dung trong transaction */
const lockOwnGoal = async (userId, goalId, dbTx) => {
  const g = await FinancialGoal.findByPk(goalId, { transaction: dbTx, lock: dbTx.LOCK.UPDATE });
  if (!g) throw notFoundError("Không tìm thấy mục tiêu");
  if (g.userId !== userId) throw forbiddenError();
  return g;
};

/** Nap tien vao muc tieu (atomic, khoa dong). Goi trong withTransaction. */
export const contributeToGoal = async (userId, goalId, amount, dbTx) => {
  const g = await lockOwnGoal(userId, goalId, dbTx);
  // muc tieu qua han van cho nap tiep (de hoan thanh muon)
  if (!["active", "overdue"].includes(g.status)) {
    throw badRequest("Mục tiêu đã hoàn tất, tạm dừng hoặc đã hủy");
  }

  const targetCents = toCents(g.targetAmount);
  const oldCents = toCents(g.currentAmount);
  const newCents = oldCents + toCents(amount);
  /** % hoan thanh ung voi so tien (cent) */
  const pct = (cents) => (targetCents > 0 ? (cents / targetCents) * 100 : 0);

  const data = { currentAmount: fromCents(newCents) };
  if (newCents >= targetCents) data.status = "completed";
  await g.update(data, { transaction: dbTx });

  if (data.status === "completed") {
    await createNotification(
      userId,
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
    // Moc vua vuot qua lan nap nay (lay moc cao nhat neu vuot nhieu moc 1 luc)
    const milestone = [75, 50, 25].find((v) => pct(oldCents) < v && pct(newCents) >= v);
    if (milestone) {
      await createNotification(
        userId,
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
};

/** Rut tien khoi muc tieu (atomic, khoa dong). */
export const withdrawFromGoalBalance = async (userId, goalId, amount, dbTx) => {
  const g = await lockOwnGoal(userId, goalId, dbTx);
  if (g.status === "cancelled") throw badRequest("Mục tiêu đã hủy");

  const amountCents = toCents(amount);
  const currentCents = toCents(g.currentAmount);
  if (amountCents > currentCents) {
    throw badRequest("Số tiền rút vượt quá số tiền hiện có trong mục tiêu");
  }
  const remainingCents = currentCents - amountCents;
  const data = { currentAmount: fromCents(remainingCents) };
  // Rut xuong duoi muc tieu thi muc tieu "dang thuc hien" tro lai
  if (g.status === "completed" && remainingCents < toCents(g.targetAmount)) data.status = "active";
  await g.update(data, { transaction: dbTx });
  return g;
};
