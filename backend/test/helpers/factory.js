import crypto from "crypto";
import request from "supertest";
import { createApp } from "../../src/app.js";
import {
  User,
  Wallet,
  Category,
  Transaction,
  WalletBalanceHistory,
} from "../../src/models/index.js";
import { signAccessToken } from "../../src/utils/jwt.js";

export const app = createApp();

const uid = () => crypto.randomBytes(6).toString("hex");

export const createUser = async (overrides = {}) => {
  const id = uid();
  const user = await User.create({
    username: `user_${id}`,
    email: `user_${id}@test.local`,
    hashedPassword: "not-a-real-hash",
    displayName: `User ${id}`,
    isVerified: true,
    ...overrides,
  });
  const token = signAccessToken({ id: user.id });
  return { user, token, auth: { Authorization: `Bearer ${token}` } };
};

export const createWallet = (userId, overrides = {}) =>
  Wallet.create({
    userId,
    name: `Ví ${uid()}`,
    type: "cash",
    balance: 0,
    initialBalance: 0,
    currency: "VND",
    ...overrides,
  });

export const createCategory = (userId, type = "expense", overrides = {}) =>
  Category.create({ userId, name: `Danh mục ${uid()}`, type, ...overrides });

export const balanceOf = async (walletId) => Number((await Wallet.findByPk(walletId)).balance);

/** Tong amountChanged trong lich su phai khop chenh lech so du thuc te */
export const historyDelta = async (walletId) =>
  Number((await WalletBalanceHistory.sum("amountChanged", { where: { walletId } })) || 0);

export const countTransactions = (where) => Transaction.count({ where });

export const api = () => request(app);

export const today = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Ban n request song song, tra ve mang response */
export const parallel = (n, makeRequest) =>
  Promise.all(Array.from({ length: n }, (_, i) => makeRequest(i)));
