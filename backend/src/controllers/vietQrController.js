import { asyncHandler } from "../utils/asyncHandler.js";
import { created, ok } from "../utils/response.js";
import * as qr from "../services/vietQrService.js";
import * as splits from "../services/billSplitService.js";
import { notifyWalletChanged } from "../services/sharedWalletService.js";

// ----- tai khoan nhan tien
export const banks = asyncHandler(async (req, res) => ok(res, { banks: qr.listBanks() }));
export const listAccounts = asyncHandler(async (req, res) => ok(res, { accounts: await qr.listBankAccounts(req.user.id) }));
export const createAccount = asyncHandler(async (req, res) =>
  created(res, { account: await qr.createBankAccount(req.user.id, req.body) }, "Đã thêm tài khoản nhận tiền")
);
export const updateAccount = asyncHandler(async (req, res) =>
  ok(res, { account: await qr.updateBankAccount(req.user.id, Number(req.params.id), req.body) }, "Đã lưu")
);
export const deleteAccount = asyncHandler(async (req, res) => ok(res, await qr.deleteBankAccount(req.user.id, Number(req.params.id)), "Đã xoá"));
export const receiveQr = asyncHandler(async (req, res) => ok(res, await qr.receiveQr(req.user.id, req.body)));

// ----- QR thu no
export const debtQr = asyncHandler(async (req, res) => ok(res, await qr.debtQr(req.user.id, Number(req.params.id), req.query)));

// ----- chia tien
export const listSplits = asyncHandler(async (req, res) => ok(res, { splits: await splits.listBillSplits(req.user.id, req.query) }));
export const getSplit = asyncHandler(async (req, res) => ok(res, { split: await splits.getBillSplit(req.user.id, Number(req.params.id)) }));
export const createSplit = asyncHandler(async (req, res) => {
  const split = await splits.createBillSplit(req.user.id, req.body);
  await notifyWalletChanged([split.walletId], { entity: "transaction", action: "create", ids: [split.transactionId] });
  return created(res, { split }, `Đã chia tiền cho ${split.participants.length} người`);
});
export const deleteSplit = asyncHandler(async (req, res) => {
  const split = await splits.getBillSplit(req.user.id, Number(req.params.id));
  const result = await splits.deleteBillSplit(req.user.id, split.id);
  await notifyWalletChanged([split.walletId], { entity: "transaction", action: "delete", ids: split.transactionId ? [split.transactionId] : [] });
  return ok(res, result, "Đã xoá lần chia tiền");
});
