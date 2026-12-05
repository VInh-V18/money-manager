/**
 * Xu ly request VietQR: tai khoan nhan tien + ma QR (/api/bank-accounts), QR thu no (/api/debts/:id/qr),
 * chia tien nhom (/api/bill-splits). Logic nam o services/vietQrService.js va services/billSplitService.js.
 */

import { asyncHandler } from "../utils/asyncHandler.js";
import { created, ok } from "../utils/response.js";
import * as qr from "../services/vietQrService.js";
import * as splits from "../services/billSplitService.js";
import { notifyWalletChanged } from "../services/sharedWalletService.js";

// ----- tai khoan nhan tien
/** GET /api/bank-accounts/banks: Danh sach ngan hang ho tro VietQR (ma BIN) */
export const banks = asyncHandler(async (req, res) => ok(res, { banks: qr.listBanks() }));
/** GET /api/bank-accounts: Tai khoan nhan tien (tao ma VietQR) */
export const listAccounts = asyncHandler(async (req, res) => ok(res, { accounts: await qr.listBankAccounts(req.user.id) }));
/** POST /api/bank-accounts: Them tai khoan nhan tien */
export const createAccount = asyncHandler(async (req, res) =>
  created(res, { account: await qr.createBankAccount(req.user.id, req.body) }, "Đã thêm tài khoản nhận tiền")
);
/** PUT /api/bank-accounts/:id: Sua ten chu tai khoan / dat lam mac dinh */
export const updateAccount = asyncHandler(async (req, res) =>
  ok(res, { account: await qr.updateBankAccount(req.user.id, Number(req.params.id), req.body) }, "Đã lưu")
);
/** DELETE /api/bank-accounts/:id: Xoa tai khoan nhan tien */
export const deleteAccount = asyncHandler(async (req, res) => ok(res, await qr.deleteBankAccount(req.user.id, Number(req.params.id)), "Đã xoá"));
/** POST /api/bank-accounts/qr: Tao ma VietQR nhan tien (so tien + noi dung tuy chon) */
export const receiveQr = asyncHandler(async (req, res) => ok(res, await qr.receiveQr(req.user.id, req.body)));

// ----- QR thu no
/** GET /api/debts/:id/qr: Ma VietQR de nguoi no chuyen tra phan con lai (kem ma doi soat tu gach no) */
export const debtQr = asyncHandler(async (req, res) => ok(res, await qr.debtQr(req.user.id, Number(req.params.id), req.query)));

// ----- chia tien
/** GET /api/bill-splits: Cac lan chia tien nhom + tien do thu */
export const listSplits = asyncHandler(async (req, res) => ok(res, { splits: await splits.listBillSplits(req.user.id, req.query) }));
/** GET /api/bill-splits/:id: Chi tiet lan chia tien */
export const getSplit = asyncHandler(async (req, res) => ok(res, { split: await splits.getBillSplit(req.user.id, Number(req.params.id)) }));
/** POST /api/bill-splits: Chia hoa don: 1 giao dich chi tong + khoan no cho tung nguoi */
export const createSplit = asyncHandler(async (req, res) => {
  const split = await splits.createBillSplit(req.user.id, req.body);
  // Chia tien tao 1 giao dich chi (phan da tra ca hoa don) -> bao thiet bi khac tai lai vi
  await notifyWalletChanged([split.walletId], { entity: "transaction", action: "create", ids: [split.transactionId] });
  return created(res, { split }, `Đã chia tiền cho ${split.participants.length} người`);
});
/** DELETE /api/bill-splits/:id: Xoa lan chia tien (khi chua ai tra) */
export const deleteSplit = asyncHandler(async (req, res) => {
  const split = await splits.getBillSplit(req.user.id, Number(req.params.id));
  const result = await splits.deleteBillSplit(req.user.id, split.id);
  await notifyWalletChanged([split.walletId], { entity: "transaction", action: "delete", ids: split.transactionId ? [split.transactionId] : [] });
  return ok(res, result, "Đã xoá lần chia tiền");
});
