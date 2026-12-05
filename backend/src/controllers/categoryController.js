/**
 * Xu ly request /api/categories: danh muc thu / chi cua nguoi dung (CRUD, cay cha - con).
 * Chan xoa danh muc dang co giao dich / danh muc con / danh muc he thong.
 */

import { asyncHandler } from "../utils/asyncHandler.js";
import { ok, created } from "../utils/response.js";
import { badRequest } from "../utils/errors.js";
import { Category, Transaction } from "../models/index.js";
import { findOwnedOrThrow } from "../services/ownershipService.js";

/**
 * Danh muc cha (khoa ngoai client gui len -> loi 400): phai cua user, cung loai thu/chi,
 * va khi sua thi khong duoc la chinh no hoac con/chau cua no (chong vong lap).
 * @param {number} userId
 * @param {number | null | undefined} parentId
 * @param {{ type: string, selfId?: number }} opts
 */
const assertValidParent = async (userId, parentId, { type, selfId }) => {
  if (parentId === undefined || parentId === null) return;
  if (parentId === selfId) throw badRequest("Không thể chọn chính nó làm danh mục cha");
  const parent = await Category.findOne({ where: { id: parentId, userId } });
  if (!parent) throw badRequest("Danh mục cha không tồn tại hoặc không thuộc về bạn");
  if (parent.type !== type) throw badRequest("Danh mục cha và con phải cùng loại (thu/chi)");
  if (selfId === undefined) return;

  // Di nguoc chuoi cha cua danh muc cha moi: gap lai chinh no = tao vong lap
  const seen = new Set([selfId]);
  for (let cursor = parent; cursor; ) {
    if (seen.has(cursor.id)) throw badRequest("Không thể chọn danh mục con/cháu làm danh mục cha");
    seen.add(cursor.id);
    cursor = cursor.parentId ? await Category.findOne({ where: { id: cursor.parentId, userId } }) : null;
  }
};

/** GET /api/categories: Danh sach danh muc */
export const listCategories = asyncHandler(async (req, res) => {
  const where = { userId: req.user.id };
  if (req.query.type) where.type = req.query.type;

  const categories = await Category.findAll({
    where,
    order: [
      ["type", "ASC"],
      ["sortOrder", "ASC"],
      ["name", "ASC"],
    ],
    include: [{ model: Category, as: "children" }],
  });
  return ok(res, { categories });
});

/** GET /api/categories/:id: Chi tiet danh muc */
export const getCategory = asyncHandler(async (req, res) => {
  const cat = await findOwnedOrThrow(Category, req.params.id, req.user.id, { notFound: "Không tìm thấy danh mục" });
  return ok(res, { category: cat });
});

/** POST /api/categories: Tao danh muc */
export const createCategory = asyncHandler(async (req, res) => {
  await assertValidParent(req.user.id, req.body.parentId, { type: req.body.type });
  const cat = await Category.create({ ...req.body, userId: req.user.id });
  return created(res, { category: cat }, "Tạo danh mục thành công");
});

/** PUT /api/categories/:id: Sua danh muc */
export const updateCategory = asyncHandler(async (req, res) => {
  const cat = await findOwnedOrThrow(Category, req.params.id, req.user.id, { notFound: "Không tìm thấy danh mục" });
  await assertValidParent(req.user.id, req.body.parentId, { type: cat.type, selfId: cat.id });
  await cat.update(req.body);
  return ok(res, { category: cat }, "Cập nhật danh mục thành công");
});

/** DELETE /api/categories/:id: Xoa danh muc */
export const deleteCategory = asyncHandler(async (req, res) => {
  const cat = await findOwnedOrThrow(Category, req.params.id, req.user.id, { notFound: "Không tìm thấy danh mục" });

  if (cat.isSystem) {
    throw badRequest("Không thể xóa danh mục hệ thống");
  }

  // check co giao dich dung danh muc nay khong
  const txCount = await Transaction.count({ where: { categoryId: cat.id } });
  if (txCount > 0) {
    throw badRequest(`Danh mục này có ${txCount} giao dịch. Hãy chuyển sang danh mục khác trước khi xóa.`);
  }

  // check con danh muc con khong
  const childCount = await Category.count({ where: { parentId: cat.id } });
  if (childCount > 0) {
    throw badRequest(`Danh mục này có ${childCount} danh mục con. Hãy xóa các danh mục con trước.`);
  }

  await cat.destroy(); // soft delete
  return ok(res, null, "Đã xóa danh mục");
});
