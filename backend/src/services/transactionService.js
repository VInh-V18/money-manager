/**
 * Service xu ly logic cot loi cua giao dich:
 *   - Tao GD -> cong/tru vi tuong ung
 *   - Sua GD -> hoan tac so du cu, ap dung so du moi
 *   - Xoa / khoi phuc GD -> hoan tac / ap dung lai so du
 *   - Chuyen tien giua 2 vi
 *
 * Nguyen tac dong bo (concurrency):
 *   1. Moi ham nhan dbTx (Sequelize transaction) -> atomic, loi la rollback.
 *   2. Vi LUON duoc khoa (SELECT ... FOR UPDATE) theo thu tu id TANG DAN qua
 *      lockWallets(). Thu tu khoa co dinh => 2 request nguoc chieu (A->B va
 *      B->A) khong the cho nhau vong tron => khong deadlock.
 *   3. Kiem tra so du chi duoc lam SAU khi da khoa vi => khong co race
 *      "check-then-act" (2 request cung qua kiem tra roi cung tru tien).
 *   4. Moi phep cong tru tien quy ve cent (utils/money.js).
 */
import { Op } from "sequelize";
import {
  Transaction,
  Wallet,
  WalletBalanceHistory,
  WalletTransfer,
} from "../models/index.js";
import { badRequest, notFoundError, forbiddenError } from "../utils/errors.js";
import { toCents, fromCents, formatMoney } from "../utils/money.js";
import { formatDate, today } from "../utils/date.js";
import { runAfterCommit } from "../utils/dbTransaction.js";
import { createNotification } from "./notificationService.js";
import { cache } from "../libs/redis.js";
import { assertOwnedCategory } from "./ownershipService.js";
import { assertStrictBudgets } from "./budgetService.js";
import { computeBaseAmount, currencyDecimals, getConversionRate } from "./currencyService.js";

/** Xoa cache "anh chup tai chinh" cua AI sau khi commit (du lieu vua doi) */
const invalidateAiContext = (userId, dbTx) =>
  runAfterCommit(dbTx, () => cache.del(`ai:ctx:${userId}`));

/** Ngay "YYYY-MM-DD" cach hom nay `days` ngay ve truoc */
const daysAgoDateOnly = (days) => {
  const date = today();
  date.setDate(date.getDate() - days);
  return formatDate(date);
};

/**
 * Khoa nhieu vi theo thu tu id tang dan (tuan tu, KHONG Promise.all).
 * Tra ve Map<id, Wallet>. Nem 404/403 neu vi khong ton tai / khong thuoc user.
 */
export const lockWallets = async (walletIds, dbTx, { userId } = {}) => {
  const ids = [...new Set(walletIds.map(Number))].sort((a, b) => a - b);
  const map = new Map();
  for (const id of ids) {
    const wallet = await Wallet.findByPk(id, {
      transaction: dbTx,
      lock: dbTx.LOCK.UPDATE,
    });
    if (!wallet) throw notFoundError("Ví không tồn tại");
    if (userId !== undefined && wallet.userId !== userId) {
      throw forbiddenError("Ví không thuộc về bạn");
    }
    map.set(id, wallet);
  }
  return map;
};

/**
 * Khoa lai chinh dong giao dich trong dbTx va tra ve ban moi nhat.
 * Dung cho sua/xoa/khoi phuc de 2 request dong thoi khong hoan tac 2 lan.
 */
export const lockTransactionRow = async (id, dbTx, { paranoid = true } = {}) =>
  Transaction.findByPk(id, {
    transaction: dbTx,
    lock: dbTx.LOCK.UPDATE,
    paranoid,
  });

/** Muc thay doi so du (cent) cua 1 giao dich: thu thi cong, chi thi tru; sign = -1 de hoan tac */
const signedDeltaCents = (tx, sign) => {
  const cents = toCents(tx.amount);
  return tx.type === "income" ? sign * cents : -sign * cents;
};

/** Nem loi neu so du vi (da khoa) khong du de tru `neededCents` */
const assertSufficient = (wallet, neededCents) => {
  if (toCents(wallet.balance) < neededCents) {
    throw badRequest(
      `Số dư không đủ. Ví "${wallet.name}" hiện có ${Number(wallet.balance)}, cần ${fromCents(neededCents)}`
    );
  }
};

/**
 * Cong/tru so du tren 1 vi DA KHOA + ghi lich su so du + canh bao so du thap.
 */
export const changeWalletBalance = async ({
  wallet,
  deltaCents,
  userId,
  reason,
  referenceType,
  referenceId,
  dbTx,
}) => {
  const beforeCents = toCents(wallet.balance);
  const afterCents = beforeCents + deltaCents;
  await wallet.update({ balance: fromCents(afterCents) }, { transaction: dbTx });
  // Ghi so cai bien dong so du (doi soat, kiem tra lech so du)
  await WalletBalanceHistory.create(
    {
      userId,
      walletId: wallet.id,
      beforeBalance: fromCents(beforeCents),
      amountChanged: fromCents(deltaCents),
      afterBalance: fromCents(afterCents),
      reason,
      referenceType,
      referenceId,
    },
    { transaction: dbTx }
  );

  // canh bao so du thap - toi da 1 lan/ngay/vi, chi khi tien giam
  const threshold = wallet.lowBalanceThreshold;
  const todayStr = formatDate(today());
  if (
    deltaCents < 0 &&
    threshold !== null &&
    threshold !== undefined &&
    toCents(threshold) > 0 &&
    afterCents <= toCents(threshold) &&
    wallet.lowBalanceLastNotifiedAt !== todayStr
  ) {
    await createNotification(
      userId,
      {
        type: "low_balance",
        severity: "warning",
        title: "Số dư ví thấp",
        message: `Ví "${wallet.name}" còn ${formatMoney(fromCents(afterCents), wallet.currency)}, thấp hơn ngưỡng ${formatMoney(threshold, wallet.currency)}.`,
        relatedEntity: { entityType: "wallet", entityId: wallet.id },
      },
      dbTx
    );
    await wallet.update({ lowBalanceLastNotifiedAt: todayStr }, { transaction: dbTx });
  }
  return fromCents(afterCents);
};

/** Ap dung (sign = +1) hoac hoan tac (sign = -1) tac dong cua giao dich len so du vi */
const applyTxToWallet = (tx, wallet, sign, reason, dbTx) =>
  changeWalletBalance({
    wallet,
    deltaCents: signedDeltaCents(tx, sign),
    userId: tx.userId,
    reason,
    referenceType: "transaction",
    referenceId: tx.id,
    dbTx,
  });

/**
 * Canh bao "chi tieu bat thuong": khoan chi >= 2,5 lan trung binh 90 ngay (cung danh muc) va >= 100.000;
 * can it nhat 5 giao dich de so sanh.
 */
const detectAbnormalExpense = async (tx, dbTx, currency = "VND") => {
  if (tx.type !== "expense" || tx.baseAmount === null || tx.baseAmount === undefined) return;
  const amount = Number(tx.baseAmount);
  const where = {
    id: { [Op.ne]: tx.id },
    userId: tx.userId,
    type: "expense",
    transactionDate: { [Op.gte]: daysAgoDateOnly(90) },
  };
  if (tx.categoryId) where.categoryId = tx.categoryId;

  const [count, total] = await Promise.all([
    Transaction.count({ where, transaction: dbTx }),
    Transaction.sum("baseAmount", { where, transaction: dbTx }),
  ]);
  if (count < 5) return;

  const average = Number(total || 0) / count;
  const isAbnormal = average > 0 && amount >= Math.max(average * 2.5, 100000);
  if (!isAbnormal) return;

  await createNotification(
    tx.userId,
    {
      type: "abnormal_spending",
      severity: "warning",
      title: "Chi tiêu bất thường",
      message: `Khoản chi ${formatMoney(amount, currency)} cao gấp ${Math.round((amount / average) * 10) / 10} lần mức trung bình ${formatMoney(average, currency)} trong 90 ngày gần đây.`,
      relatedEntity: { entityType: "transaction", entityId: tx.id },
    },
    dbTx
  );
};

/** Vi da tat hoat dong khong nhan giao dich moi (ke ca tu cron / AI / mau). */
export const assertActiveWallet = (wallet) => {
  if (wallet && wallet.isActive === false) {
    throw badRequest(`Ví "${wallet.name}" đã tắt hoạt động, không thể ghi giao dịch mới`);
  }
};

/**
 * Tao giao dich + cap nhat so du vi (atomic)
 */
export const createTransactionWithBalance = async (
  userId,
  data,
  dbTx,
  { allowNegative = false, enforceBudget = false } = {}
) => {
  // danh muc phai thuoc user va cung loai thu/chi (moi duong tao GD deu qua day)
  await assertOwnedCategory(userId, data.categoryId, { type: data.type, transaction: dbTx });
  const wallets = await lockWallets([data.walletId], dbTx, { userId });
  const wallet = wallets.get(Number(data.walletId));
  assertActiveWallet(wallet);

  if (data.type === "expense" && !allowNegative) {
    assertSufficient(wallet, toCents(data.amount));
  }
  // quy doi ve tien te chinh (bao cao/ngan sach dung baseAmount)
  const { baseCurrency, ...fx } = await computeBaseAmount({
    userId,
    walletCurrency: wallet.currency,
    amount: data.amount,
    date: data.transactionDate,
    transaction: dbTx,
  });
  if (enforceBudget && data.type === "expense") {
    await assertStrictBudgets(userId, { ...data, ...fx }, dbTx);
  }

  // Ghi giao dich, cong / tru vi, kiem tra chi bat thuong, xoa cache AI
  const tx = await Transaction.create({ ...data, ...fx, userId }, { transaction: dbTx });
  await applyTxToWallet(tx, wallet, +1, "transaction_create", dbTx);
  await detectAbnormalExpense(tx, dbTx, baseCurrency);
  invalidateAiContext(userId, dbTx);
  return tx;
};

/**
 * Sua giao dich + cap nhat so du (atomic)
 *   - Khoa dong GD + ca vi cu va vi moi (theo thu tu id)
 *   - Hoan tac tac dong cu, kiem tra so du, ap dung tac dong moi
 *
 * @param txId id giao dich (se duoc khoa va doc lai trong dbTx)
 */
export const updateTransactionWithBalance = async (
  userId,
  txId,
  newData,
  dbTx,
  { allowNegative = false, enforceBudget = false } = {}
) => {
  const tx = await lockTransactionRow(txId, dbTx);
  if (!tx) throw notFoundError("Không tìm thấy giao dịch");
  if (tx.userId !== userId) throw forbiddenError();

  const oldValue = tx.toJSON();
  const targetWalletId = Number(newData.walletId ?? tx.walletId);
  const wallets = await lockWallets([tx.walletId, targetWalletId], dbTx, { userId });
  const oldWallet = wallets.get(Number(tx.walletId));
  const newWallet = wallets.get(targetWalletId);

  // chuyen GD sang vi da tat hoat dong -> chan (sua tai cho tren vi cu van cho phep)
  if (targetWalletId !== Number(tx.walletId)) assertActiveWallet(newWallet);

  // 1. hoan tac GD cu
  await applyTxToWallet(tx, oldWallet, -1, "transaction_update_rollback", dbTx);

  // 2. kiem tra so du voi gia tri moi (sau khi da hoan tac)
  const newType = newData.type ?? tx.type;
  const newAmount = newData.amount ?? tx.amount;
  const newCategoryId = newData.categoryId !== undefined ? newData.categoryId : tx.categoryId;
  await assertOwnedCategory(userId, newCategoryId, { type: newType, transaction: dbTx });
  if (newType === "expense" && !allowNegative) {
    assertSufficient(newWallet, toCents(newAmount));
  }
  const newDate = newData.transactionDate ?? tx.transactionDate;
  const { baseCurrency: _base, ...fx } = await computeBaseAmount({
    userId,
    walletCurrency: newWallet.currency,
    amount: newAmount,
    date: newDate,
    transaction: dbTx,
  });
  if (enforceBudget && newType === "expense") {
    await assertStrictBudgets(
      userId,
      {
        categoryId: newCategoryId,
        amount: newAmount,
        ...fx,
        transactionDate: newDate,
        excludeTransactionId: tx.id,
      },
      dbTx
    );
  }

  // 3. cap nhat GD + ap dung tac dong moi
  await tx.update({ ...newData, ...fx }, { transaction: dbTx });
  await applyTxToWallet(tx, newWallet, +1, "transaction_update_apply", dbTx);
  invalidateAiContext(userId, dbTx);

  return { transaction: tx, oldValue };
};

/**
 * Xoa giao dich + hoan tac so du. Khoa dong GD truoc => 2 request xoa dong thoi
 * chi hoan tac 1 lan (request sau thay GD da bi xoa -> 404).
 */
export const deleteTransactionWithBalance = async (userId, txId, dbTx) => {
  const tx = await lockTransactionRow(txId, dbTx);
  if (!tx) throw notFoundError("Không tìm thấy giao dịch");
  if (tx.userId !== userId) throw forbiddenError();

  const oldValue = tx.toJSON();
  const wallets = await lockWallets([tx.walletId], dbTx);
  await applyTxToWallet(tx, wallets.get(Number(tx.walletId)), -1, "transaction_delete", dbTx);
  await tx.destroy({ transaction: dbTx });
  invalidateAiContext(userId, dbTx);
  return { transaction: tx, oldValue };
};

/**
 * Khoi phuc giao dich tu thung rac va ap dung lai so du. Mac dinh cho phep so du am
 * (khoi phuc lai dung lich su da xay ra).
 */
export const restoreTransactionWithBalance = async (
  userId,
  txId,
  dbTx,
  { allowNegative = true } = {}
) => {
  const tx = await lockTransactionRow(txId, dbTx, { paranoid: false });
  if (!tx) throw notFoundError("Không tìm thấy giao dịch");
  if (tx.userId !== userId) throw forbiddenError();
  if (!tx.deletedAt) throw badRequest("Giao dịch chưa bị xóa");

  const oldValue = tx.toJSON();
  const wallets = await lockWallets([tx.walletId], dbTx);
  const wallet = wallets.get(Number(tx.walletId));
  if (tx.type === "expense" && !allowNegative) {
    assertSufficient(wallet, toCents(tx.amount));
  }
  await tx.restore({ transaction: dbTx });
  await applyTxToWallet(tx, wallet, +1, "transaction_restore", dbTx);
  invalidateAiContext(userId, dbTx);
  return { transaction: tx, oldValue };
};

/** Lam tron so cent theo so chu so le cua tien te (VND, JPY, KRW: so nguyen) */
const roundCentsToCurrency = (cents, currency) => {
  const decimals = currencyDecimals(currency);
  if (decimals >= 2) return Math.round(cents);
  const unit = 10 ** (2 - decimals);
  return Math.round(cents / unit) * unit;
};

/**
 * Chuyen tien giua 2 vi:
 *   - Tru fromWallet (amount + fee), cong toWallet (amount)
 *   - Tao record WalletTransfer + 2 dong lich su so du
 *
 * Co y KHONG tao GD income/expense vi se lam sai bao cao thu chi.
 */
export const transferBetweenWallets = async (userId, data, dbTx) => {
  const { fromWalletId, toWalletId, amount, fee = 0, transferDate, note } = data;

  if (Number(fromWalletId) === Number(toWalletId)) {
    throw badRequest("Ví nguồn và ví đích phải khác nhau");
  }

  const wallets = await lockWallets([fromWalletId, toWalletId], dbTx, { userId });
  const fromWallet = wallets.get(Number(fromWalletId));
  const toWallet = wallets.get(Number(toWalletId));

  if (!fromWallet.isActive || !toWallet.isActive) {
    throw badRequest("Không thể chuyển tiền với ví đã ngừng hoạt động");
  }
  const amountCents = toCents(amount);
  const feeCents = toCents(fee);

  // Hai vi khac loai tien: so tien nhan = so nguoi dung nhap (theo sao ke) hoac quy doi theo ty gia
  const fromCurrency = String(fromWallet.currency || "VND").toUpperCase();
  const toCurrency = String(toWallet.currency || "VND").toUpperCase();
  let toAmountCents = amountCents;
  let exchangeRate = null;
  if (fromCurrency !== toCurrency) {
    if (data.toAmount !== undefined && data.toAmount !== null) {
      toAmountCents = toCents(data.toAmount);
      exchangeRate = toAmountCents / amountCents;
    } else {
      const rate = await getConversionRate(fromCurrency, toCurrency, transferDate, { transaction: dbTx });
      if (rate === null) {
        throw badRequest(`Chưa có tỷ giá ${fromCurrency} → ${toCurrency}. Hãy nhập số tiền ví đích nhận được.`);
      }
      toAmountCents = Math.round(amountCents * rate);
      exchangeRate = rate;
    }
    toAmountCents = roundCentsToCurrency(toAmountCents, toCurrency);
    if (toAmountCents <= 0) throw badRequest("Số tiền nhận phải lớn hơn 0");
    // Ty gia thuc te sau khi lam tron theo tien vi dich (luu lai de hien thi)
    exchangeRate = toAmountCents / amountCents;
  }
  // Vi nguon bi tru ca so tien chuyen lan phi chuyen
  const totalDeductCents = amountCents + feeCents;
  if (toCents(fromWallet.balance) < totalDeductCents) {
    throw badRequest(
      `Số dư không đủ. Ví nguồn "${fromWallet.name}" cần ${fromCents(totalDeductCents)}`
    );
  }

  const transfer = await WalletTransfer.create(
    {
      userId,
      fromWalletId: fromWallet.id,
      toWalletId: toWallet.id,
      amount: fromCents(amountCents),
      fee: fromCents(feeCents),
      toAmount: exchangeRate === null ? null : fromCents(toAmountCents),
      exchangeRate,
      transferDate,
      note,
    },
    { transaction: dbTx }
  );

  // Cap nhat tuan tu (cung 1 connection) theo thu tu id da khoa
  const common = { userId, referenceType: "wallet_transfer", referenceId: transfer.id, dbTx };
  await changeWalletBalance({
    ...common,
    wallet: fromWallet,
    deltaCents: -totalDeductCents,
    reason: "wallet_transfer_out",
  });
  await changeWalletBalance({
    ...common,
    wallet: toWallet,
    deltaCents: toAmountCents,
    reason: "wallet_transfer_in",
  });

  invalidateAiContext(userId, dbTx);
  return transfer;
};
