// @ts-check
/**
 * Tai khoan nhan tien + ma VietQR: nhan tien bat ky, thu no, chia tien nhom.
 * Khoan no "nguoi khac no minh" co ma doi soat ngan (MMxxxxxx) trong noi dung chuyen khoan:
 * webhook ngan hang (SePay/Casso) thay ma nay -> tu gach no, khong can danh dau tay.
 */
import crypto from "crypto";
import QRCode from "qrcode";
import { Op } from "sequelize";
import { BankAccount, Debt } from "../models/index.js";
import { badRequest, notFoundError } from "../utils/errors.js";
import { bankByBin, buildVietQrPayload, sanitizeQrMessage, VIETQR_BANKS } from "../utils/vietqr.js";
import { getUserBaseCurrency } from "./currencyService.js";

export const MAX_BANK_ACCOUNTS = 10;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // bo I, O, 0, 1 de doc khong nham
export const PAYMENT_CODE_RE = /MM([A-HJ-NP-Z2-9]{6})/gi;

/** Danh sach ngan hang ho tro VietQR (ma BIN, ten) */
export const listBanks = () => VIETQR_BANKS;

/** @param {any} a */
const serializeAccount = (a) => {
  const bank = bankByBin(a.bankBin);
  return {
    id: a.id,
    bankBin: a.bankBin,
    bankCode: bank?.code ?? null,
    bankName: bank?.name ?? `BIN ${a.bankBin}`,
    accountNumber: a.accountNumber,
    accountName: a.accountName,
    isDefault: a.isDefault,
  };
};

/** Ten chu TK: in hoa khong dau (giong ten tren ung dung ngan hang) @param {unknown} name */
const normalizeHolder = (name) => (name ? sanitizeQrMessage(name, 100).toUpperCase() || null : null);

/** @param {number} userId */
export const listBankAccounts = async (userId) =>
  (await BankAccount.findAll({ where: { userId }, order: [["isDefault", "DESC"], ["id", "ASC"]] })).map(serializeAccount);

/** @param {number} userId @param {{ bankBin: string, accountNumber: string, accountName?: string | null, isDefault?: boolean }} data */
export const createBankAccount = async (userId, data) => {
  const count = await BankAccount.count({ where: { userId } });
  if (count >= MAX_BANK_ACCOUNTS) throw badRequest(`Tối đa ${MAX_BANK_ACCOUNTS} tài khoản nhận tiền`);
  const accountNumber = data.accountNumber.replace(/\s+/g, "");
  // kiem tra som: payload tao duoc thi moi luu
  buildVietQrPayload({ bin: data.bankBin, accountNumber });
  const makeDefault = data.isDefault || count === 0;
  if (makeDefault) await BankAccount.update({ isDefault: false }, { where: { userId } });
  const account = await BankAccount.create({ userId, bankBin: data.bankBin, accountNumber, accountName: normalizeHolder(data.accountName), isDefault: makeDefault });
  return serializeAccount(account);
};

/** @param {number} userId @param {number} id @param {{ accountName?: string | null, isDefault?: boolean }} data */
export const updateBankAccount = async (userId, id, data) => {
  const account = await BankAccount.findOne({ where: { id, userId } });
  if (!account) throw notFoundError("Không tìm thấy tài khoản");
  if (data.isDefault) await BankAccount.update({ isDefault: false }, { where: { userId, id: { [Op.ne]: id } } });
  await account.update({
    ...(data.accountName !== undefined ? { accountName: normalizeHolder(data.accountName) } : {}),
    ...(data.isDefault !== undefined ? { isDefault: data.isDefault } : {}),
  });
  return serializeAccount(account);
};

/** @param {number} userId @param {number} id */
export const deleteBankAccount = async (userId, id) => {
  const account = await BankAccount.findOne({ where: { id, userId } });
  if (!account) throw notFoundError("Không tìm thấy tài khoản");
  await account.destroy();
  if (account.get("isDefault")) {
    const next = await BankAccount.findOne({ where: { userId }, order: [["id", "ASC"]] });
    await next?.update({ isDefault: true });
  }
  return { deleted: true };
};

/** @param {number} userId @param {number | null | undefined} accountId */
const pickAccount = async (userId, accountId) => {
  const account = accountId
    ? await BankAccount.findOne({ where: { id: accountId, userId } })
    : await BankAccount.findOne({ where: { userId }, order: [["isDefault", "DESC"], ["id", "ASC"]] });
  if (!account) throw badRequest(accountId ? "Không tìm thấy tài khoản nhận tiền" : "Thêm tài khoản nhận tiền (Cài đặt → VietQR) trước khi tạo mã QR");
  return account;
};

/**
 * @param {any} account
 * @param {{ amount?: number | null, message?: string | null }} opts
 */
const renderQr = async (account, { amount = null, message = null }) => {
  const roundedAmount = amount && amount > 0 ? Math.round(amount) : null;
  const note = sanitizeQrMessage(message);
  const payload = buildVietQrPayload({ bin: account.bankBin, accountNumber: account.accountNumber, amount: roundedAmount, message: note });
  const dataUrl = await QRCode.toDataURL(payload, { errorCorrectionLevel: "M", margin: 2, width: 360 });
  return { payload, dataUrl, amount: roundedAmount, message: note || null, account: serializeAccount(account) };
};

/** QR nhan tien bat ky @param {number} userId @param {{ accountId?: number, amount?: number | null, message?: string | null }} data */
export const receiveQr = async (userId, { accountId, amount = null, message = null }) =>
  renderQr(await pickAccount(userId, accountId), { amount, message });

/** Ma doi soat ngan, khong trung trong cac khoan no cua nguoi dung @param {number} userId @param {any} [dbTx] */
export const newPaymentCode = async (userId, dbTx) => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const bytes = crypto.randomBytes(6);
    const code = `MM${Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("")}`;
    const taken = await Debt.count({ where: { userId, paymentCode: code }, paranoid: false, transaction: dbTx });
    if (!taken) return code;
  }
  throw new Error("Không tạo được mã đối soát");
};

/**
 * QR de nguoi no chuyen tra phan con lai (khoan "nguoi khac no minh").
 * @param {number} userId @param {number} debtId @param {{ accountId?: number }} [opts]
 */
export const debtQr = async (userId, debtId, { accountId } = {}) => {
  /** @type {any} */
  const debt = await Debt.findOne({ where: { id: debtId, userId } });
  if (!debt) throw notFoundError("Không tìm thấy khoản nợ");
  if (debt.type !== "owed_to_me") throw badRequest("Chỉ tạo QR cho khoản người khác nợ bạn");
  if (debt.status === "paid") throw badRequest("Khoản này đã trả đủ");
  if ((await getUserBaseCurrency(userId)) !== "VND") throw badRequest("VietQR chỉ dùng cho khoản nợ tính bằng VND");
  if (!debt.paymentCode) await debt.update({ paymentCode: await newPaymentCode(userId) });
  const remaining = Math.max(0, Number(debt.amount) - Number(debt.paidAmount || 0));
  const account = await pickAccount(userId, accountId);
  // ma doi soat dat dau: ngan hang co cat noi dung thi van con ma
  const message = `${debt.paymentCode} ${sanitizeQrMessage(debt.personName, 14)}`;
  return { ...(await renderQr(account, { amount: remaining, message })), debtId: debt.id, paymentCode: debt.paymentCode };
};

/**
 * Tim khoan no co ma doi soat xuat hien trong noi dung chuyen khoan (tien vao).
 * @param {number} userId @param {string | null} description @param {any} [dbTx]
 */
export const findDebtByPaymentText = async (userId, description, dbTx) => {
  if (!description) return null;
  const codes = [...String(description).toUpperCase().matchAll(PAYMENT_CODE_RE)].map((m) => `MM${m[1].toUpperCase()}`);
  if (!codes.length) return null;
  return Debt.findOne({
    where: { userId, paymentCode: { [Op.in]: [...new Set(codes)] }, type: "owed_to_me", status: { [Op.ne]: "paid" } },
    transaction: dbTx,
  });
};
