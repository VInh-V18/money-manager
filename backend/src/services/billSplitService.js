// @ts-check
/**
 * Chia tien nhom: minh tra ca hoa don.
 *   - 1 giao dich chi = TONG hoa don (dung so ngan hang tru -> webhook/sao ke khop, khong ghi trung)
 *   - moi nguoi con lai = 1 khoan "nguoi khac no minh" (+ ma doi soat VietQR)
 * Chia deu: phan le (do lam tron toi don vi tien) do nguoi tra hoa don chiu.
 */
import { BillSplit, Debt, Transaction, Wallet } from "../models/index.js";
import { badRequest, notFoundError } from "../utils/errors.js";
import { fromCents, toCents } from "../utils/money.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { createTransactionWithBalance, deleteTransactionWithBalance } from "./transactionService.js";
import { currencyDecimals, getUserBaseCurrency } from "./currencyService.js";
import { newPaymentCode } from "./vietQrService.js";

export const MAX_PARTICIPANTS = 30;

/**
 * Tinh phan cua tung nguoi (theo cents).
 * @param {{ totalAmount: number, mode: "equal" | "custom", includeMe: boolean, myShare?: number | null, participants: Array<{ name: string, amount?: number | null }>, decimals: number }} input
 * @returns {{ myShareCents: number, shares: number[] }}
 */
export const computeShares = ({ totalAmount, mode, includeMe, myShare = null, participants, decimals }) => {
  const total = toCents(totalAmount);
  const unit = decimals >= 2 ? 1 : 10 ** (2 - decimals); // VND: 100 cents = 1 dong
  if (total % unit !== 0) throw badRequest("Tổng tiền không hợp lệ với loại tiền của ví");
  if (mode === "custom") {
    const shares = participants.map((p) => {
      const cents = toCents(p.amount ?? 0);
      if (cents <= 0) throw badRequest(`Nhập số tiền cho ${p.name}`);
      if (cents % unit !== 0) throw badRequest(`Số tiền của ${p.name} không hợp lệ với loại tiền của ví`);
      return cents;
    });
    const mine = includeMe ? toCents(myShare ?? 0) : 0;
    if (mine < 0 || mine % unit !== 0) throw badRequest("Phần của bạn không hợp lệ");
    const sum = shares.reduce((a, b) => a + b, 0) + mine;
    if (sum !== total) throw badRequest(`Tổng các phần (${fromCents(sum)}) phải bằng tổng hoá đơn (${fromCents(total)})`);
    return { myShareCents: mine, shares };
  }
  const people = participants.length + (includeMe ? 1 : 0);
  const units = total / unit;
  const each = Math.floor(units / people) * unit;
  if (each <= 0) throw badRequest("Số tiền quá nhỏ để chia");
  const shares = participants.map(() => each);
  // phan du: nguoi tra hoa don chiu (neu khong tinh minh -> cong vao nguoi dau tien)
  const remainder = total - each * people;
  if (includeMe) return { myShareCents: each + remainder, shares };
  shares[0] += remainder;
  return { myShareCents: 0, shares };
};

/** @param {any} split @param {any[]} debts */
const serialize = (split, debts) => {
  const participants = debts.map((d) => ({
    debtId: d.id,
    name: d.personName,
    phone: d.personPhone,
    amount: Number(d.amount),
    paidAmount: Number(d.paidAmount || 0),
    status: d.status,
    paymentCode: d.paymentCode,
  }));
  const owed = participants.reduce((s, p) => s + p.amount, 0);
  const collected = participants.reduce((s, p) => s + p.paidAmount, 0);
  return {
    id: split.id,
    title: split.title,
    walletId: split.walletId,
    transactionId: split.transactionId,
    totalAmount: Number(split.totalAmount),
    myShare: Number(split.myShare),
    splitDate: split.splitDate,
    note: split.note,
    owed,
    collected,
    settled: participants.every((p) => p.status === "paid"),
    participants,
    createdAt: split.createdAt,
  };
};

/**
 * @param {number} userId
 * @param {{ title: string, totalAmount: number, walletId: number, categoryId?: number | null, splitDate: string, dueDate?: string | null,
 *   mode: "equal" | "custom", includeMe: boolean, myShare?: number | null, note?: string | null, allowNegative?: boolean,
 *   participants: Array<{ name: string, phone?: string | null, amount?: number | null }> }} data
 */
export const createBillSplit = async (userId, data) => {
  if (!data.participants.length) throw badRequest("Thêm ít nhất một người cùng chia");
  if (data.participants.length > MAX_PARTICIPANTS) throw badRequest(`Tối đa ${MAX_PARTICIPANTS} người`);
  /** @type {any} */
  const wallet = await Wallet.findOne({ where: { id: data.walletId, userId } });
  if (!wallet) throw badRequest("Ví không hợp lệ");
  const currency = String(wallet.currency || "VND").toUpperCase();
  // khoan no tinh theo tien te chinh -> chi chia tien bang vi cung loai tien
  const base = await getUserBaseCurrency(userId);
  if (currency !== base) throw badRequest(`Khoản nợ tính bằng ${base}; hãy chọn ví ${base} để chia tiền`);
  const { myShareCents, shares } = computeShares({ ...data, decimals: currencyDecimals(currency) });

  const result = await withTransaction(async (/** @type {any} */ dbTx) => {
    const split = await BillSplit.create(
      {
        userId,
        walletId: wallet.id,
        title: data.title,
        totalAmount: data.totalAmount,
        myShare: fromCents(myShareCents),
        splitDate: data.splitDate,
        note: data.note ?? null,
      },
      { transaction: dbTx }
    );
    const names = data.participants.map((p) => p.name).join(", ");
    const tx = await createTransactionWithBalance(
      userId,
      {
        walletId: wallet.id,
        categoryId: data.categoryId ?? null,
        type: "expense",
        subType: "regular",
        amount: data.totalAmount,
        description: data.title.slice(0, 255),
        note: `Chia tiền với ${names}`.slice(0, 1000),
        transactionDate: data.splitDate,
        metadata: { source: "bill_split", billSplitId: split.id },
      },
      dbTx,
      // ghi nhan chi tieu that: khong chan theo ngan sach
      { allowNegative: Boolean(data.allowNegative), enforceBudget: false }
    );
    await split.update({ transactionId: tx.id }, { transaction: dbTx });
    const debts = [];
    for (const [i, p] of data.participants.entries()) {
      debts.push(
        await Debt.create(
          {
            userId,
            walletId: wallet.id,
            type: "owed_to_me",
            personName: p.name,
            personPhone: p.phone ?? null,
            amount: fromCents(shares[i]),
            paidAmount: 0,
            borrowedDate: data.splitDate,
            dueDate: data.dueDate ?? null,
            status: "active",
            note: `Chia tiền: ${data.title}`.slice(0, 500),
            billSplitId: split.id,
            paymentCode: await newPaymentCode(userId, dbTx),
          },
          { transaction: dbTx }
        )
      );
    }
    return serialize(split, debts);
  });
  return result;
};

/** @param {number} userId @param {{ limit?: number }} [q] */
export const listBillSplits = async (userId, { limit = 30 } = {}) => {
  const splits = await BillSplit.findAll({ where: { userId }, order: [["splitDate", "DESC"], ["id", "DESC"]], limit: Math.min(limit, 100) });
  if (!splits.length) return [];
  /** @type {any[]} */
  const debts = await Debt.findAll({ where: { userId, billSplitId: splits.map((/** @type {any} */ s) => s.get("id")) }, order: [["id", "ASC"]] });
  return splits.map((/** @type {any} */ s) => serialize(s, debts.filter((d) => d.get("billSplitId") === s.get("id"))));
};

/** @param {number} userId @param {number} id */
export const getBillSplit = async (userId, id) => {
  const split = await BillSplit.findOne({ where: { id, userId } });
  if (!split) throw notFoundError("Không tìm thấy lần chia tiền");
  const debts = await Debt.findAll({ where: { userId, billSplitId: id }, order: [["id", "ASC"]] });
  return serialize(split, debts);
};

/**
 * Xoa lan chia tien (nhap nham): chi khi CHUA ai tra -> xoa cac khoan no + hoan giao dich chi.
 * @param {number} userId @param {number} id
 */
export const deleteBillSplit = async (userId, id) => {
  const split = await BillSplit.findOne({ where: { id, userId } });
  if (!split) throw notFoundError("Không tìm thấy lần chia tiền");
  /** @type {any[]} */
  const debts = await Debt.findAll({ where: { userId, billSplitId: id } });
  if (debts.some((d) => Number(d.get("paidAmount") || 0) > 0)) {
    throw badRequest("Đã có người trả tiền — không xoá được. Hãy sửa từng khoản nợ.");
  }
  await withTransaction(async (/** @type {any} */ dbTx) => {
    await Debt.destroy({ where: { userId, billSplitId: id }, transaction: dbTx });
    const txId = split.get("transactionId");
    if (txId && (await Transaction.count({ where: { id: txId, userId }, transaction: dbTx }))) {
      await deleteTransactionWithBalance(userId, txId, dbTx);
    }
    await split.destroy({ transaction: dbTx });
  });
  return { deleted: true };
};
