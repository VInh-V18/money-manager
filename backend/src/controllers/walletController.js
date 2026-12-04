import { Op, fn, col } from "sequelize";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ok, created } from "../utils/response.js";
import { notFoundError, forbiddenError, badRequest } from "../utils/errors.js";
import {
  Wallet,
  Transaction,
  WalletBalanceHistory,
  WalletTransfer,
  FixedExpense,
  ExpenseTemplate,
  FinancialGoal,
} from "../models/index.js";
import { summarizeBalances } from "../services/walletService.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { transferBetweenWallets } from "../services/transactionService.js";
import { writeActivityLog } from "../services/activityLogService.js";
import { reconcileWallet, listReconciliations } from "../services/reconcileService.js";
import { emitDataChanged } from "../utils/socket.js";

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
  const { totalBalance, baseCurrency, balancesByCurrency } = summarizeBalances(wallets);

  return ok(res, { wallets, totalBalance, baseCurrency, balancesByCurrency });
});

export const getWallet = asyncHandler(async (req, res) => {
  const wallet = await Wallet.findByPk(req.params.id);
  if (!wallet) throw notFoundError("Không tìm thấy ví");
  if (wallet.userId !== req.user.id) throw forbiddenError();
  return ok(res, { wallet });
});

export const createWallet = asyncHandler(async (req, res) => {
  const { name, type, initialBalance, currency, color, icon, note, lowBalanceThreshold, excludeFromTotal } = req.body;
  const wallet = await Wallet.create({
    name, type, currency, color, icon, note, lowBalanceThreshold, excludeFromTotal,
    userId: req.user.id,
    balance: initialBalance ?? 0,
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

export const deleteWallet = asyncHandler(async (req, res) => {
  const wallet = await Wallet.findByPk(req.params.id);
  if (!wallet) throw notFoundError("Không tìm thấy ví");
  if (wallet.userId !== req.user.id) throw forbiddenError();

  // check con giao dich active khong
  const txCount = await Transaction.count({ where: { walletId: wallet.id } });
  if (txCount > 0) {
    return res.status(400).json({
      success: false,
      message: `Ví này còn ${txCount} giao dịch. Hãy tắt hoạt động thay vì xóa, hoặc xóa các giao dịch trước.`,
    });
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

export const getWalletHistory = asyncHandler(async (req, res) => {
  const walletId = Number(req.params.id);
  const wallet = await Wallet.findByPk(walletId);
  if (!wallet) throw notFoundError("Không tìm thấy ví");
  if (wallet.userId !== req.user.id) throw forbiddenError();

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

  const { rows, count } = await Transaction.findAndCountAll({
    where: { userId: req.user.id, walletId },
    order: [
      ["transactionDate", "DESC"],
      ["createdAt", "DESC"],
    ],
    limit,
    offset: (page - 1) * limit,
  });

  return ok(res, {
    items: rows,
    pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) },
  });
});

export const getWalletBalanceHistory = asyncHandler(async (req, res) => {
  const walletId = Number(req.params.id);
  const wallet = await Wallet.findByPk(walletId);
  if (!wallet) throw notFoundError("Không tìm thấy ví");
  if (wallet.userId !== req.user.id) throw forbiddenError();

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const { rows, count } = await WalletBalanceHistory.findAndCountAll({
    where: { userId: req.user.id, walletId },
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
export const reconcile = asyncHandler(async (req, res) => {
  const result = await withTransaction((dbTx) => reconcileWallet(req.user.id, req.params.id, req.body, dbTx));
  const { reconciliation, transaction, wallet } = result;
  const message =
    reconciliation.mode === "matched"
      ? "Số dư đã khớp, đã ghi nhận lần đối soát"
      : reconciliation.mode === "adjust"
        ? "Đã điều chỉnh số dư theo thực tế"
        : "Đã ghi chênh lệch thành giao dịch";
  emitDataChanged(req.user.id, { entity: "wallet", action: "reconcile", ids: [wallet.id] });
  return ok(res, { reconciliation, transaction, wallet }, message);
});

export const listWalletReconciliations = asyncHandler(async (req, res) => {
  const wallet = await Wallet.findOne({ where: { id: req.params.id, userId: req.user.id } });
  if (!wallet) throw notFoundError("Không tìm thấy ví");
  const items = await listReconciliations(req.user.id, wallet.id);
  return ok(res, { items });
});
