/**
 * Thuc thi / huy cac hanh dong AI de xuat, sau khi NGUOI DUNG xac nhan.
 * Moi lan thuc thi deu chay lai qua service chuan (khoa vi, kiem tra so du, quyen so huu).
 */
import { Op } from "sequelize";
import { AiPendingAction, FixedExpense } from "../models/index.js";
import { assertOwnedRefs } from "../services/ownershipService.js";
import { firstDueOnOrAfter } from "../services/fixedExpenseService.js";
import { assertOwnReceiptUrl } from "../services/fileService.js";
import { formatDate, today } from "../utils/date.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { AppError, badRequest, notFoundError, conflictError } from "../utils/errors.js";
import { createTransactionWithBalance, transferBetweenWallets } from "../services/transactionService.js";
import { contributeToGoal } from "../services/goalService.js";
import { recordDebtPayment } from "../services/debtService.js";
import { writeActivityLog } from "../services/activityLogService.js";

/** De xuat -> JSON cho client; de xuat qua han ma chua xu ly thi hien la "expired" */
export const serializeAction = (a) => {
  const expired = a.status === "pending" && new Date(a.expiresAt) < new Date();
  return {
    id: a.id,
    kind: a.kind,
    status: expired ? "expired" : a.status,
    preview: a.preview,
    result: a.result || null,
    error: a.error || null,
    expiresAt: a.expiresAt,
    sessionId: a.sessionId,
  };
};

const runners = {
  create_transaction: async (userId, p, dbTx) => {
    // anh hoa don phai la file cua chinh user (payload do server tao, kiem tra lai cho chac)
    if (p.receiptUrl) await assertOwnReceiptUrl(userId, p.receiptUrl);
    const tx = await createTransactionWithBalance(
      userId,
      {
        walletId: p.walletId,
        categoryId: p.categoryId,
        type: p.type,
        subType: "regular",
        amount: p.amount,
        description: p.description,
        note: p.note,
        transactionDate: p.transactionDate,
        receiptUrl: p.receiptUrl || null,
        metadata: { source: p.source || "ai_agent" },
      },
      dbTx,
      { enforceBudget: true }
    );
    return { entity: "transaction", transactionId: tx.id };
  },
  transfer: async (userId, p, dbTx) => {
    const t = await transferBetweenWallets(userId, p, dbTx);
    return { entity: "wallet_transfer", transferId: t.id };
  },
  goal_contribution: async (userId, p, dbTx) => {
    const g = await contributeToGoal(userId, p.goalId, p.amount, dbTx);
    return { entity: "goal", goalId: g.id, currentAmount: Number(g.currentAmount), status: g.status };
  },
  create_fixed_expense: async (userId, p, dbTx) => {
    await assertOwnedRefs(userId, { walletId: p.walletId, categoryId: p.categoryId, categoryType: "expense" }, { transaction: dbTx });
    const schedule = { frequency: p.frequency, customIntervalDays: p.customIntervalDays, startDate: p.startDate };
    const fe = await FixedExpense.create(
      {
        userId,
        walletId: p.walletId,
        categoryId: p.categoryId || null,
        name: p.name,
        amount: p.amount,
        ...schedule,
        autoDeduct: Boolean(p.autoDeduct),
        remindDaysBefore: 2,
        note: "Tạo bởi AI (đã xác nhận)",
        nextDueDate: firstDueOnOrAfter(schedule, formatDate(today())),
      },
      { transaction: dbTx }
    );
    return { entity: "fixed_expense", fixedExpenseId: fe.id };
  },
  debt_payment: async (userId, p, dbTx) => {
    const { debt, transaction } = await recordDebtPayment(userId, p.debtId, p, dbTx);
    return { entity: "debt", debtId: debt.id, status: debt.status, transactionId: transaction?.id ?? null };
  },
};

/** Khoa de xuat cua chinh nguoi dung trong transaction; bao loi neu da xu ly; qua han thi danh dau expired */
const lockOwnAction = async (userId, id, dbTx) => {
  const action = await AiPendingAction.findByPk(id, { transaction: dbTx, lock: dbTx.LOCK.UPDATE });
  // khong phan biet "khong ton tai" va "cua nguoi khac" -> khong lo id
  if (!action || action.userId !== userId) throw notFoundError("Không tìm thấy đề xuất");
  if (action.status !== "pending") throw conflictError(`Đề xuất đã ở trạng thái "${action.status}"`);
  if (new Date(action.expiresAt) < new Date()) {
    await action.update({ status: "expired", resolvedAt: new Date() }, { transaction: dbTx });
    return { action, expired: true };
  }
  return { action, expired: false };
};

/**
 * Nguoi dung bam "Xac nhan": thuc thi de xuat (tao giao dich, chuyen tien, nap muc tieu, tra no...) trong
 * 1 transaction; loi thi danh dau failed kem ly do. Chi luc nay du lieu moi thuc su thay doi.
 */
export const confirmAction = async (userId, id, { ipAddress } = {}) => {
  let expired = false;
  let action;
  try {
    action = await withTransaction(async (dbTx) => {
      const locked = await lockOwnAction(userId, id, dbTx);
      if (locked.expired) {
        expired = true;
        return locked.action;
      }
      const a = locked.action;
      const runner = runners[a.kind];
      if (!runner) throw badRequest("Loại đề xuất không hỗ trợ");
      const result = await runner(userId, a.payload, dbTx);
      await a.update({ status: "executed", result, resolvedAt: new Date(), error: null }, { transaction: dbTx });
      await writeActivityLog({
        userId,
        action: "ai_action_confirm",
        entityType: "ai_pending_action",
        entityId: a.id,
        payload: { kind: a.kind, payload: a.payload, result },
        ipAddress,
        transaction: dbTx,
      });
      return a;
    });
  } catch (err) {
    // Loi nghiep vu (vd khong du so du): transaction da rollback, de xuat van "pending"
    // de nguoi dung nap tien roi bam lai. Luu loi gan nhat de hien thi.
    if (err instanceof AppError && err.statusCode < 500 && err.statusCode !== 404 && err.statusCode !== 409) {
      await AiPendingAction.update({ error: err.message.slice(0, 500) }, { where: { id, userId, status: "pending" } });
    }
    throw err;
  }
  if (expired) throw new AppError("Đề xuất đã hết hạn, hãy yêu cầu AI tạo lại", 410);
  return serializeAction(action);
};

/** Nguoi dung bam "Huy": danh dau cancelled, khong thay doi du lieu */
export const cancelAction = async (userId, id) => {
  const action = await withTransaction(async (dbTx) => {
    const { action: a } = await lockOwnAction(userId, id, dbTx);
    await a.update({ status: "cancelled", resolvedAt: new Date() }, { transaction: dbTx });
    return a;
  });
  return serializeAction(action);
};

/** 50 de xuat gan nhat (loc theo trang thai / phien chat); "pending" chi gom de xuat con han */
export const listActions = async (userId, { status, sessionId } = {}) => {
  const where = { userId };
  if (status) where.status = status;
  if (sessionId) where.sessionId = sessionId;
  if (status === "pending") where.expiresAt = { [Op.gt]: new Date() };
  const rows = await AiPendingAction.findAll({ where, order: [["createdAt", "DESC"]], limit: 50 });
  return rows.map(serializeAction);
};

