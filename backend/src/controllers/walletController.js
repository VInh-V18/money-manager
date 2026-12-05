/**
 * Xu ly request /api/wallets: vi (tao / sua / xoa), chuyen tien, lich su, doi soat so du, vi chia se.
 * Controller chi doc request, kiem tra quyen, goi service va tra JSON. Logic so du nam o services/transactionService.js,
 * quyen tren vi chia se o services/sharedWalletService.js.
 */

import { Op } from "sequelize";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ok, created } from "../utils/response.js";
import { notFoundError, forbiddenError, badRequest } from "../utils/errors.js";
import {
  Category,
  Wallet,
  Transaction,
  WalletBalanceHistory,
  WalletTransfer,
  FixedExpense,
  ExpenseTemplate,
  FinancialGoal,
} from "../models/index.js";
import { summarizeUserBalances } from "../services/currencyService.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { transferBetweenWallets } from "../services/transactionService.js";
import { writeActivityLog } from "../services/activityLogService.js";
import { reconcileWallet, listReconciliations } from "../services/reconcileService.js";
import {
  getWalletAccess,
  inviteMember,
  listInvitations,
  listMembers,
  listSharedWallets,
  listWalletCategories,
  removeAllMembers,
  removeMember,
  respondInvitation,
  updateMemberRole,
} from "../services/sharedWalletService.js";
import { User } from "../models/index.js";
import { emitDataChanged } from "../utils/socket.js";

/** GET /api/wallets: Danh sach vi + tong so du quy doi */
export const listWallets = asyncHandler(async (req, res) => {
  const wallets = await Wallet.findAll({
    where: { userId: req.user.id },
    order: [
      ["isActive", "DESC"],
      ["createdAt", "ASC"],
    ],
  });

  // Tong so du chi cong cac vi cung loai tien chinh (VND); vi ngoai te
  // duoc tach rieng trong balancesByCurrency thay vi cong lan vao nhau.
  const [summary, sharedWallets] = await Promise.all([
    summarizeUserBalances(req.user.id, wallets),
    // vi nguoi khac chia se: hien rieng, khong cong vao tong so du cua minh
    listSharedWallets(req.user.id),
  ]);

  return ok(res, { wallets, ...summary, sharedWallets });
});

/** GET /api/wallets/:id: Chi tiet vi */
export const getWallet = asyncHandler(async (req, res) => {
  const { wallet, role } = await getWalletAccess(req.user.id, Number(req.params.id));
  return ok(res, { wallet, role });
});

/** POST /api/wallets: Tao vi */
export const createWallet = asyncHandler(async (req, res) => {
  // Chi lay cac truong duoc phep (client khong tu dat balance)
  const { name, type, initialBalance, currency, color, icon, note, lowBalanceThreshold, excludeFromTotal } = req.body;
  const wallet = await Wallet.create({
    name, type, currency, color, icon, note, lowBalanceThreshold, excludeFromTotal,
    userId: req.user.id,
    balance: initialBalance ?? 0,  // luc tao: so du hien tai = so du ban dau
    initialBalance: initialBalance ?? 0,
  });
  await writeActivityLog({
    userId: req.user.id,
    action: "create",
    entityType: "wallet",
    entityId: wallet.id,
    payload: { newValue: wallet.toJSON() },
    ipAddress: req.ip,
  });
  return created(res, { wallet }, "Tạo ví thành công");
});

/** PUT /api/wallets/:id: Sua vi */
export const updateWallet = asyncHandler(async (req, res) => {
  const wallet = await Wallet.findByPk(req.params.id);
  if (!wallet) throw notFoundError("Không tìm thấy ví");
  if (wallet.userId !== req.user.id) throw forbiddenError();

  // balance/initialBalance không được update trực tiếp qua API này
  const { name, type, currency, color, icon, note, lowBalanceThreshold, isActive, excludeFromTotal } = req.body;
  // Doi loai tien khi vi da co giao dich/chuyen tien -> so lieu cu bi hieu sai
  // (100000 VND thanh 100000 USD). Chi cho doi khi vi con trong.
  if (currency !== undefined && currency !== (wallet.currency || "VND")) {
    const used =
      (await Transaction.count({ where: { walletId: wallet.id }, paranoid: false })) +
      (await WalletTransfer.count({
        where: { [Op.or]: [{ fromWalletId: wallet.id }, { toWalletId: wallet.id }] },
      }));
    if (used > 0) {
      throw badRequest("Không thể đổi loại tiền của ví đã có giao dịch. Hãy tạo ví mới với loại tiền khác.");
    }
  }

  // Giu ban truoc khi sua de ghi nhat ky (so sanh truoc / sau)
  const oldValue = wallet.toJSON();
  await wallet.update({ name, type, currency, color, icon, note, lowBalanceThreshold, isActive, excludeFromTotal });
  await writeActivityLog({
    userId: req.user.id,
    action: "update",
    entityType: "wallet",
    entityId: wallet.id,
    payload: { oldValue, newValue: wallet.toJSON() },
    ipAddress: req.ip,
  });
  return ok(res, { wallet }, "Cập nhật ví thành công");
});

/** DELETE /api/wallets/:id: Xoa vi (chi khi chua co giao dich) */
export const deleteWallet = asyncHandler(async (req, res) => {
  const wallet = await Wallet.findByPk(req.params.id);
  if (!wallet) throw notFoundError("Không tìm thấy ví");
  if (wallet.userId !== req.user.id) throw forbiddenError();

  // check con giao dich active khong
  const txCount = await Transaction.count({ where: { walletId: wallet.id } });
  if (txCount > 0) {
    throw badRequest(`Ví này còn ${txCount} giao dịch. Hãy tắt hoạt động thay vì xóa, hoặc xóa các giao dịch trước.`);
  }

  const transferCount = await WalletTransfer.count({
    where: { [Op.or]: [{ fromWalletId: wallet.id }, { toWalletId: wallet.id }] },
  });
  if (transferCount > 0) {
    throw badRequest(
      `Ví này còn ${transferCount} lần chuyển tiền trong lịch sử. Hãy tắt hoạt động thay vì xóa.`
    );
  }

  // Khoan chi co dinh dang chay ma tro vao vi da xoa -> cron bao loi moi ky
  const activeFixed = await FixedExpense.count({ where: { walletId: wallet.id, isActive: true } });
  if (activeFixed > 0) {
    throw badRequest(
      `Ví đang được dùng bởi ${activeFixed} khoản chi cố định. Hãy đổi ví hoặc tắt các khoản đó trước.`
    );
  }

  // soft delete (paranoid) + go lien ket mem (mau GD, muc tieu) khoi vi
  const oldValue = wallet.toJSON();
  await withTransaction(async (dbTx) => {
    await ExpenseTemplate.update({ walletId: null }, { where: { walletId: wallet.id }, transaction: dbTx });
    await FinancialGoal.update({ walletId: null }, { where: { walletId: wallet.id }, transaction: dbTx });
    await removeAllMembers(wallet.id, { transaction: dbTx });
    await wallet.destroy({ transaction: dbTx });
  });
  await writeActivityLog({
    userId: req.user.id,
    action: "delete",
    entityType: "wallet",
    entityId: wallet.id,
    payload: { oldValue },
    ipAddress: req.ip,
  });
  return ok(res, null, "Đã xóa ví");
});

/** POST /api/wallets/transfer: Chuyen tien giua hai vi (khac tien te thi quy doi) */
export const transferMoney = asyncHandler(async (req, res) => {
  const transfer = await withTransaction(async (dbTx) => {
    const createdTransfer = await transferBetweenWallets(req.user.id, req.body, dbTx);
    await writeActivityLog({
      userId: req.user.id,
      action: "transfer",
      entityType: "wallet_transfer",
      entityId: createdTransfer.id,
      payload: { newValue: createdTransfer.toJSON() },
      ipAddress: req.ip,
      transaction: dbTx,
    });
    return createdTransfer;
  });
  return created(res, { transfer }, "Chuyển tiền thành công");
});

/** GET /api/wallets/:id/history: Lich su giao dich cua vi */
export const getWalletHistory = asyncHandler(async (req, res) => {
  const walletId = Number(req.params.id);
  // chu vi va thanh vien vi chia se deu xem duoc giao dich cua vi
  const { wallet, role } = await getWalletAccess(req.user.id, walletId);

  // Phan trang: page >= 1, limit 1-100 (mac dinh 20)
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

  const { rows, count } = await Transaction.findAndCountAll({
    // Giao dich nam trong "so" cua chu vi (userId = chu vi, ke ca khi nguoi xem la thanh vien)
    where: { userId: wallet.userId, walletId },
    include: [
      { model: Category, attributes: ["id", "name", "icon", "color", "type"] },
      { model: User, as: "createdBy", attributes: ["id", "displayName"] },
    ],
    order: [
      ["transactionDate", "DESC"],
      ["createdAt", "DESC"],
    ],
    limit,
    offset: (page - 1) * limit,
  });

  return ok(res, {
    items: rows,
    role,
    pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) },
  });
});

/** GET /api/wallets/:id/balance-history: Lich su bien dong so du */
export const getWalletBalanceHistory = asyncHandler(async (req, res) => {
  const walletId = Number(req.params.id);
  const { wallet } = await getWalletAccess(req.user.id, walletId);

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const { rows, count } = await WalletBalanceHistory.findAndCountAll({
    where: { userId: wallet.userId, walletId },
    order: [["createdAt", "DESC"]],
    limit,
    offset: (page - 1) * limit,
  });

  return ok(res, {
    items: rows,
    pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) },
  });
});

// ===== Doi soat so du =====
/** POST /api/wallets/:id/reconcile: Doi soat so du thuc te, tao giao dich dieu chinh */
export const reconcile = asyncHandler(async (req, res) => {
  const result = await withTransaction((dbTx) => reconcileWallet(req.user.id, req.params.id, req.body, dbTx));
  const { reconciliation, transaction, wallet } = result;
  // Thong bao theo ket qua: khop san / da dieu chinh so du / da ghi chenh lech thanh giao dich
  const message =
    reconciliation.mode === "matched"
      ? "Số dư đã khớp, đã ghi nhận lần đối soát"
      : reconciliation.mode === "adjust"
        ? "Đã điều chỉnh số dư theo thực tế"
        : "Đã ghi chênh lệch thành giao dịch";
  // Bao cac thiet bi khac dang mo app tai lai so du
  emitDataChanged(req.user.id, { entity: "wallet", action: "reconcile", ids: [wallet.id] });
  return ok(res, { reconciliation, transaction, wallet }, message);
});

/** GET /api/wallets/:id/reconciliations: Lich su doi soat */
export const listWalletReconciliations = asyncHandler(async (req, res) => {
  const wallet = await Wallet.findOne({ where: { id: req.params.id, userId: req.user.id } });
  if (!wallet) throw notFoundError("Không tìm thấy ví");
  const items = await listReconciliations(req.user.id, wallet.id);
  return ok(res, { items });
});

// ===== Vi chia se =====
/** GET /api/wallets/:id/members: Thanh vien vi chung */
export const getMembers = asyncHandler(async (req, res) => ok(res, await listMembers(req.user.id, Number(req.params.id))));

/** POST /api/wallets/:id/members: Moi thanh vien vao vi chung */
export const addMember = asyncHandler(async (req, res) => {
  const member = await inviteMember(req.user.id, Number(req.params.id), req.body);
  await writeActivityLog({
    userId: req.user.id,
    action: "INVITE_WALLET_MEMBER",
    entityType: "wallet",
    entityId: Number(req.params.id),
    payload: { memberUserId: member.userId, role: member.role },
    ipAddress: req.ip,
  });
  return created(res, { member }, "Đã gửi lời mời");
});

/** PATCH /api/wallets/:id/members/:memberId: Doi vai tro thanh vien */
export const changeMemberRole = asyncHandler(async (req, res) => {
  const member = await updateMemberRole(req.user.id, Number(req.params.id), Number(req.params.memberId), req.body.role);
  return ok(res, { member }, "Đã cập nhật quyền");
});

/** DELETE /api/wallets/:id/members/:memberId: Go thanh vien / roi vi chung */
export const deleteMember = asyncHandler(async (req, res) => {
  const result = await removeMember(req.user.id, Number(req.params.id), Number(req.params.memberId));
  return ok(res, result, result.left ? "Đã rời ví" : "Đã xóa thành viên");
});

/** GET /api/wallets/shared/invitations: Loi moi vi chung dang cho */
export const getInvitations = asyncHandler(async (req, res) => ok(res, { items: await listInvitations(req.user.id) }));

/** POST /api/wallets/shared/invitations/:memberId/accept: Nhan loi moi vi chung */
export const acceptInvitation = asyncHandler(async (req, res) =>
  ok(res, await respondInvitation(req.user.id, Number(req.params.memberId), true), "Đã tham gia ví")
);

/** POST /api/wallets/shared/invitations/:memberId/decline: Tu choi loi moi vi chung */
export const declineInvitation = asyncHandler(async (req, res) =>
  ok(res, await respondInvitation(req.user.id, Number(req.params.memberId), false), "Đã từ chối lời mời")
);

/** GET /api/wallets/:id/categories: Danh muc dung duoc trong vi chung */
export const getWalletCategories = asyncHandler(async (req, res) =>
  ok(res, { categories: await listWalletCategories(req.user.id, Number(req.params.id)) })
);
