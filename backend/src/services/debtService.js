/**
 * Tra / thu no (dung chung cho API va tro ly AI): cong don so da tra, co vi thi tao giao dich tru / cong tien,
 * du tien thi chuyen trang thai da tra.
 */

import { Debt, Wallet } from "../models/index.js";
import { getUserBaseCurrency } from "./currencyService.js";
import { badRequest, notFoundError, forbiddenError } from "../utils/errors.js";
import { addMoney, compareMoney } from "../utils/money.js";
import { createTransactionWithBalance } from "./transactionService.js";

/**
 * Ghi nhan tra no (atomic). Khoa dong Debt -> 2 lan tra dong thoi khong vuot tong no.
 * Neu co walletId: tao GD expense (minh no nguoi khac) hoac income (nguoi khac tra minh).
 * txExtras (chi dung noi bo, vd webhook ngan hang): metadata them, idempotencyKey, gio giao dich.
 */
export const recordDebtPayment = async (userId, debtId, { amount, walletId, payDate, note }, dbTx, txExtras = {}) => {
  const d = await Debt.findByPk(debtId, { transaction: dbTx, lock: dbTx.LOCK.UPDATE });
  if (!d) throw notFoundError("Không tìm thấy khoản nợ");
  if (d.userId !== userId) throw forbiddenError();
  if (d.status === "paid") throw badRequest("Khoản nợ đã trả hết");

  const newPaid = addMoney(d.paidAmount, amount);
  if (compareMoney(newPaid, d.amount) > 0) {
    throw badRequest(`Số tiền trả (${newPaid}) vượt tổng nợ (${Number(d.amount)})`);
  }

  await d.update(
    { paidAmount: newPaid, status: compareMoney(newPaid, d.amount) >= 0 ? "paid" : "active" },
    { transaction: dbTx }
  );

  let transaction = null;
  if (walletId) {
    // khoan no tinh theo tien te chinh -> chi tra/thu qua vi cung loai tien (tranh tru sai don vi)
    const [wallet, baseCurrency] = await Promise.all([
      Wallet.findOne({ where: { id: walletId, userId }, attributes: ["currency"], transaction: dbTx }),
      getUserBaseCurrency(userId, { transaction: dbTx }),
    ]);
    if (wallet && String(wallet.currency || "VND").toUpperCase() !== baseCurrency) {
      throw badRequest(`Khoản nợ tính bằng ${baseCurrency}; hãy chọn ví ${baseCurrency} để thanh toán`);
    }
    const txType = d.type === "owed_by_me" ? "expense" : "income";
    const desc = d.type === "owed_by_me" ? `Trả nợ ${d.personName}` : `${d.personName} trả nợ`;
    transaction = await createTransactionWithBalance(
      userId,
      {
        walletId,
        type: txType,
        subType: "regular",
        amount,
        description: desc,
        note,
        transactionDate: payDate,
        ...(txExtras.transactionTime ? { transactionTime: txExtras.transactionTime } : {}),
        ...(txExtras.idempotencyKey ? { idempotencyKey: txExtras.idempotencyKey } : {}),
        metadata: { ...(txExtras.metadata || {}), source: "debt_payment", debtId: d.id },
      },
      dbTx
    );
  }
  return { debt: d, transaction };
};
