/**
 * Kiem tra khoa ngoai thuoc ve user hien tai (chong IDOR).
 * Moi noi nhan walletId / categoryId tu client deu phai di qua day.
 */
import { Wallet, Category } from "../models/index.js";
import { badRequest } from "../utils/errors.js";

const isSet = (v) => v !== undefined && v !== null && v !== "";

export const assertOwnedWallet = async (userId, walletId, { transaction, label = "Ví" } = {}) => {
  if (!isSet(walletId)) return null;
  const wallet = await Wallet.findOne({ where: { id: walletId, userId }, transaction });
  if (!wallet) throw badRequest(`${label} không tồn tại hoặc không thuộc về bạn`);
  return wallet;
};

export const assertOwnedCategory = async (userId, categoryId, { type, transaction } = {}) => {
  if (!isSet(categoryId)) return null;
  const category = await Category.findOne({ where: { id: categoryId, userId }, transaction });
  if (!category) throw badRequest("Danh mục không tồn tại hoặc không thuộc về bạn");
  if (type && category.type !== type) {
    throw badRequest(
      `Danh mục "${category.name}" là danh mục ${category.type === "income" ? "thu" : "chi"}, không khớp loại ${type === "income" ? "thu" : "chi"}`
    );
  }
  return category;
};

/** Kiem tra cung luc walletId + categoryId (bo qua truong khong co) */
export const assertOwnedRefs = async (userId, { walletId, categoryId, categoryType } = {}, opts = {}) => {
  const [wallet, category] = await Promise.all([
    assertOwnedWallet(userId, walletId, opts),
    assertOwnedCategory(userId, categoryId, { ...opts, type: categoryType }),
  ]);
  return { wallet, category };
};
