/**
 * Xu ly request /api/debts: khoan no (CRUD, tinh lai hien thi, tu chuyen qua han) va tra no.
 * Tra no co tru / cong vi nen nam o services/debtService.js (dung chung voi tro ly AI).
 */

import { Op } from "sequelize";
import { assertOwnedWallet, findOwnedOrThrow } from "../services/ownershipService.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ok, created } from "../utils/response.js";
import { badRequest } from "../utils/errors.js";
import { Debt } from "../models/index.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { recordDebtPayment } from "../services/debtService.js";
import { formatDate, today } from "../utils/date.js";

/**
 * Tinh lai don gian: I = P * r * t (r = %/nam, t = nam)
 * Tinh lai kep: A = P * (1 + r)^t - P
 */
const calcInterest = (principal, ratePercent, interestType, borrowedDate) => {
  if (!ratePercent || !interestType || interestType === "none") return 0;
  // r: lai suat / nam (so thap phan); t: so nam tu ngay vay toi nay
  const r = Number(ratePercent) / 100;
  const msPerYear = 365.25 * 24 * 60 * 60 * 1000;
  const t = (Date.now() - new Date(borrowedDate).getTime()) / msPerYear;
  if (t <= 0) return 0;
  if (interestType === "simple") return Math.round(Number(principal) * r * t);
  if (interestType === "compound") return Math.round(Number(principal) * (Math.pow(1 + r, t) - 1));
  return 0;
};

/** Them so lieu tinh san cho frontend: con lai, tien lai, tong ca lai */
const enrichDebt = (d) => {
  const interest = calcInterest(d.amount, d.interestRate, d.interestType, d.borrowedDate);
  const totalWithInterest = Number(d.amount) + interest;
  return {
    ...d.toJSON(),
    remaining: Number(d.amount) - Number(d.paidAmount),
    interest,
    totalWithInterest,
    remainingWithInterest: Math.max(0, totalWithInterest - Number(d.paidAmount)),
  };
};

/** GET /api/debts: Danh sach khoan no */
export const listDebts = asyncHandler(async (req, res) => {
  // tu cap nhat trang thai overdue truoc khi tra
  const todayStr = formatDate(today());
  // Danh dau "qua han" cac khoan con no ma da qua ngay den han
  await Debt.update(
    { status: "overdue" },
    {
      where: {
        userId: req.user.id,
        status: "active",
        dueDate: { [Op.lt]: todayStr, [Op.ne]: null },
      },
    }
  );

  const items = await Debt.findAll({
    where: { userId: req.user.id },
    order: [
      ["status", "ASC"],
      ["dueDate", "ASC"],
    ],
  });
  return ok(res, { items: items.map(enrichDebt) });
});

/** GET /api/debts/:id: Chi tiet khoan no */
export const getDebt = asyncHandler(async (req, res) => {
  const d = await findOwnedOrThrow(Debt, req.params.id, req.user.id);
  return ok(res, { debt: enrichDebt(d) });
});

/**
 * Kiem tra va suy ra trang thai no: da tra khong vuot tong no;
 * status = paid neu tra du, overdue neu qua han, nguoc lai active.
 */
const normalizeDebt = (current, data) => {
  const amount = Number(data.amount ?? current?.amount);
  const paid = Number(data.paidAmount ?? current?.paidAmount ?? 0);
  if (paid > amount) throw badRequest(`Số đã trả (${paid}) không được lớn hơn tổng nợ (${amount})`);
  const dueDate = data.dueDate !== undefined ? data.dueDate : current?.dueDate;
  const status = paid >= amount ? "paid" : dueDate && dueDate < formatDate(today()) ? "overdue" : "active";
  return { ...data, status };
};

/** POST /api/debts: Tao khoan no */
export const createDebt = asyncHandler(async (req, res) => {
  await assertOwnedWallet(req.user.id, req.body.walletId);
  const d = await Debt.create({ ...normalizeDebt(null, req.body), userId: req.user.id });
  return created(res, { debt: enrichDebt(d) }, "Tạo thành công");
});

/** PUT /api/debts/:id: Sua khoan no */
export const updateDebt = asyncHandler(async (req, res) => {
  const d = await findOwnedOrThrow(Debt, req.params.id, req.user.id);
  await assertOwnedWallet(req.user.id, req.body.walletId);
  await d.update(normalizeDebt(d, req.body));
  return ok(res, { debt: enrichDebt(d) });
});

/** DELETE /api/debts/:id: Xoa khoan no */
export const deleteDebt = asyncHandler(async (req, res) => {
  const d = await findOwnedOrThrow(Debt, req.params.id, req.user.id);
  await d.destroy();
  return ok(res, null, "Đã xóa khoản nợ");
});

/**
 * POST /api/debts/:id/pay: Tra / thu no
 * Tra no - logic nam o services/debtService.js (dung chung voi AI agent)
 */
export const payDebt = asyncHandler(async (req, res) => {
  const { debt } = await withTransaction((dbTx) =>
    recordDebtPayment(req.user.id, req.params.id, req.body, dbTx)
  );
  return ok(res, { debt: enrichDebt(debt) }, "Đã ghi nhận thanh toán");
});
