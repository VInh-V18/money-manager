/**
 * Kiem tra quyen so huu (chong IDOR) - moi kiem tra "ban ghi nay co phai cua user khong" nam o day.
 * - findOwnedOrThrow: route /:id cua tai nguyen ca nhan -> 404 / 403.
 * - assertOwned*: khoa ngoai (walletId, categoryId) client gui len -> 400.
 * Tai nguyen dung chung (vi chia se) di qua sharedWalletService.
 */
import { Wallet, Category } from "../models/index.js";
import { badRequest, forbiddenError, notFoundError } from "../utils/errors.js";

/** Gia tri co duoc gui len khong (bo qua undefined / null / chuoi rong) */
const isSet = (v) => v !== undefined && v !== null && v !== "";

/**
 * Lay ban ghi theo khoa chinh va bat buoc thuoc nguoi dung: 404 neu khong co, 403 neu cua nguoi khac.
 *
 *   const goal = await findOwnedOrThrow(FinancialGoal, req.params.id, req.user.id);
 *   const budget = await findOwnedOrThrow(Budget, id, userId, { notFound: "Không tìm thấy ngân sách", include: [Category] });
 *
 * @param {{ findByPk: (id: any, options?: any) => Promise<any> }} Model
 * @param {string | number} id
 * @param {number} userId
 * @param {{ notFound?: string } & Record<string, any>} [options] notFound: thong bao 404; con lai chuyen cho findByPk
 */
export const findOwnedOrThrow = async (Model, id, userId, { notFound, ...findOptions } = {}) => {
  const record = await Model.findByPk(id, findOptions);
  if (!record) throw notFoundError(notFound);
  if (record.userId !== userId) throw forbiddenError();
  return record;
};

/** walletId (neu co) phai la vi cua nguoi dung; sai -> 400. Tra ve vi (hoac null neu khong gui). */
export const assertOwnedWallet = async (userId, walletId, { transaction, label = "Ví" } = {}) => {
  if (!isSet(walletId)) return null;
  const wallet = await Wallet.findOne({ where: { id: walletId, userId }, transaction });
  if (!wallet) throw badRequest(`${label} không tồn tại hoặc không thuộc về bạn`);
  return wallet;
};

/** categoryId (neu co) phai la danh muc cua nguoi dung va dung loai thu / chi (neu truyen `type`); sai -> 400. */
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
