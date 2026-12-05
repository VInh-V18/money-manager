/**
 * Doi soat so du vi voi thuc te (sao ke, dem tien mat): khop thi chi ghi nhan; lech thi dieu chinh so du
 * (mode adjust) hoac ghi phan chenh thanh 1 giao dich thu / chi (mode transaction). Luu lich su moi lan doi soat.
 */

import { WalletReconciliation } from "../models/index.js";
import { badRequest } from "../utils/errors.js";
import { fromCents, toCents } from "../utils/money.js";
import { formatDate, today } from "../utils/date.js";
import {
  assertActiveWallet,
  changeWalletBalance,
  createTransactionWithBalance,
  lockWallets,
} from "./transactionService.js";
import { assertOwnedCategory } from "./ownershipService.js";
import { writeActivityLog } from "./activityLogService.js";

/**
 * Doi soat so du vi voi so du thuc te (sao ke ngan hang, dem tien mat).
 *  - mode "adjust": chi sua so du + ghi lich su so du (khong anh huong bao cao thu chi)
 *  - mode "transaction": ghi chenh lech thanh 1 giao dich thu/chi (tinh vao bao cao,
 *    vd quen ghi khoan chi 200k) - co the chon danh muc
 *  - so du da khop: chi ghi nhan lan doi soat
 * Khoa vi truoc khi doc so du -> khong lech khi co giao dich dong thoi.
 */
export const reconcileWallet = async (userId, walletId, input, dbTx) => {
  const { actualBalance, mode = "adjust", categoryId = null, note = null } = input;
  const date = input.date || formatDate(today());

  const wallets = await lockWallets([walletId], dbTx, { userId });
  const wallet = wallets.get(Number(walletId));
  assertActiveWallet(wallet);

  const beforeCents = toCents(wallet.balance);
  const actualCents = toCents(actualBalance);
  const diffCents = actualCents - beforeCents;

  const appliedMode = diffCents === 0 ? "matched" : mode;
  let transaction = null;

  const reconciliation = await WalletReconciliation.create(
    {
      userId,
      walletId: wallet.id,
      previousBalance: fromCents(beforeCents),
      actualBalance: fromCents(actualCents),
      difference: fromCents(diffCents),
      mode: appliedMode,
      note,
      reconciledAt: date,
    },
    { transaction: dbTx }
  );

  if (appliedMode === "adjust") {
    await changeWalletBalance({
      wallet,
      deltaCents: diffCents,
      userId,
      reason: "reconcile",
      referenceType: "wallet_reconciliation",
      referenceId: reconciliation.id,
      dbTx,
    });
  } else if (appliedMode === "transaction") {
    const type = diffCents > 0 ? "income" : "expense";
    if (categoryId) await assertOwnedCategory(userId, categoryId, { type, transaction: dbTx });
    transaction = await createTransactionWithBalance(
      userId,
      {
        walletId: wallet.id,
        categoryId: categoryId || null,
        type,
        subType: "regular",
        amount: fromCents(Math.abs(diffCents)),
        description: type === "income" ? "Điều chỉnh tăng (đối soát)" : "Điều chỉnh giảm (đối soát)",
        note: note || `Đối soát ví ngày ${date}`,
        transactionDate: date,
        metadata: { reconciliationId: reconciliation.id },
      },
      dbTx,
      // so du thuc te da la su that -> khong chan vi am / ngan sach nghiem ngat
      { allowNegative: true, enforceBudget: false }
    );
    await reconciliation.update({ transactionId: transaction.id }, { transaction: dbTx });
  } else if (appliedMode !== "matched") {
    throw badRequest("Cách xử lý chênh lệch không hợp lệ");
  }

  await wallet.update({ lastReconciledAt: date }, { transaction: dbTx });
  await writeActivityLog({
    userId,
    action: "RECONCILE_WALLET",
    entityType: "wallet",
    entityId: wallet.id,
    payload: { before: fromCents(beforeCents), actual: fromCents(actualCents), difference: fromCents(diffCents), mode: appliedMode },
    transaction: dbTx,
  });

  return { reconciliation, transaction, wallet: await wallet.reload({ transaction: dbTx }) };
};

/** Lich su doi soat cua 1 vi (moi nhat truoc) */
export const listReconciliations = (userId, walletId, limit = 50) =>
  WalletReconciliation.findAll({
    where: { userId, walletId },
    order: [["createdAt", "DESC"], ["id", "DESC"]],
    limit,
  });
