/** Xu ly request /api/templates: mau ghi nhanh (CRUD) va dung mau de tao giao dich bang 1 cham. */

import { asyncHandler } from "../utils/asyncHandler.js";
import { assertOwnedRefs, findOwnedOrThrow } from "../services/ownershipService.js";
import { ok, created } from "../utils/response.js";
import { badRequest } from "../utils/errors.js";
import {
  ExpenseTemplate,
  Wallet,
  Category,
} from "../models/index.js";
import { createTransactionWithBalance } from "../services/transactionService.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { formatDate, today } from "../utils/date.js";

/** GET /api/templates: Danh sach mau giao dich */
export const listTemplates = asyncHandler(async (req, res) => {
  const items = await ExpenseTemplate.findAll({
    where: { userId: req.user.id },
    order: [
      ["isPinned", "DESC"],
      ["usageCount", "DESC"],
      ["sortOrder", "ASC"],
    ],
    include: [
      { model: Wallet, attributes: ["id", "name", "icon", "color"] },
      { model: Category, attributes: ["id", "name", "icon", "color"] },
    ],
  });
  return ok(res, { items });
});

/** GET /api/templates/:id: Chi tiet mau */
export const getTemplate = asyncHandler(async (req, res) => {
  const t = await findOwnedOrThrow(ExpenseTemplate, req.params.id, req.user.id);
  return ok(res, { template: t });
});

/** POST /api/templates: Tao mau giao dich */
export const createTemplate = asyncHandler(async (req, res) => {
  await assertOwnedRefs(req.user.id, {
    walletId: req.body.walletId,
    categoryId: req.body.categoryId,
    categoryType: req.body.type || "expense",
  });
  const t = await ExpenseTemplate.create({
    ...req.body,
    userId: req.user.id,
  });
  return created(res, { template: t }, "Tạo mẫu chi nhanh thành công");
});

/** PUT /api/templates/:id: Sua mau */
export const updateTemplate = asyncHandler(async (req, res) => {
  const t = await findOwnedOrThrow(ExpenseTemplate, req.params.id, req.user.id);
  const type = req.body.type ?? t.type;
  await assertOwnedRefs(req.user.id, {
    walletId: req.body.walletId,
    // doi loai ma giu danh muc cu -> danh muc cu cung phai khop
    // Doi loai thu/chi ma giu danh muc cu -> danh muc cu cung phai khop loai moi
    categoryId: req.body.categoryId !== undefined ? req.body.categoryId : req.body.type ? t.categoryId : undefined,
    categoryType: type,
  });
  await t.update(req.body);
  return ok(res, { template: t });
});

/** DELETE /api/templates/:id: Xoa mau */
export const deleteTemplate = asyncHandler(async (req, res) => {
  const t = await findOwnedOrThrow(ExpenseTemplate, req.params.id, req.user.id);
  await t.destroy();
  return ok(res, null, "Đã xóa");
});

/**
 * POST /api/templates/:id/use: Tao giao dich tu mau
 * Dung mau de tao giao dich nhanh.
 * Body co the override amount/wallet/desc/date; mac dinh dung gia tri tu mau.
 */
export const useTemplate = asyncHandler(async (req, res) => {
  const t = await findOwnedOrThrow(ExpenseTemplate, req.params.id, req.user.id);

  // Ghi de vi / so tien neu nguoi dung chon lai luc dung mau, khong thi lay tu mau
  const walletId = req.body.walletId ?? t.walletId;
  const amount = req.body.amount ?? t.defaultAmount;
  if (!walletId) throw badRequest("Chưa chọn ví");
  if (!amount || Number(amount) <= 0)
    throw badRequest("Số tiền không hợp lệ");

  const tx = await withTransaction(async (dbTx) => {
    const newTx = await createTransactionWithBalance(
      req.user.id,
      {
        walletId,
        categoryId: t.categoryId,
        type: t.type,
        subType: "regular",
        amount,
        description: req.body.description || t.name,
        note: t.defaultNote,
        transactionDate: req.body.transactionDate || formatDate(today()),
      },
      dbTx,
      { enforceBudget: true }
    );
    // tang dem su dung
    // Tang luot dung trong cung transaction (danh sach mau xep theo do hay dung)
    await t.increment("usageCount", { by: 1, transaction: dbTx });
    return newTx;
  });

  return created(res, { transaction: tx }, "Đã tạo giao dịch từ mẫu");
});
