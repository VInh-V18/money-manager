/**
 * Xu ly request /api/category-rules: quy tac tu phan loai giao dich (nguoi dung tao + he thong tu hoc).
 * Logic nam o services/categoryRuleService.js.
 */

import { asyncHandler } from "../utils/asyncHandler.js";
import { created, ok } from "../utils/response.js";
import * as rules from "../services/categoryRuleService.js";
import { Category } from "../models/index.js";

/** Id nguoi dung dang dang nhap */
const uid = (req) => req.user.id;

/** GET /api/category-rules: Danh sach quy tac tu phan loai (tu dat + tu hoc) */
export const list = asyncHandler(async (req, res) => ok(res, { rules: await rules.listRules(uid(req), { source: req.query.source }) }));

/** POST /api/category-rules: Them quy tac: mo ta chua/bat dau/dung bang tu khoa -> danh muc */
export const create = asyncHandler(async (req, res) => created(res, { rule: await rules.createRule(uid(req), req.body) }, "Đã thêm quy tắc"));

/** PUT /api/category-rules/:id: Sua quy tac (sua quy tac tu hoc -> thanh quy tac cua toi) */
export const update = asyncHandler(async (req, res) =>
  ok(res, { rule: await rules.updateRule(uid(req), Number(req.params.id), req.body) }, "Đã cập nhật quy tắc")
);

/** DELETE /api/category-rules/:id: Xoa quy tac */
export const remove = asyncHandler(async (req, res) => ok(res, await rules.deleteRule(uid(req), Number(req.params.id)), "Đã xoá quy tắc"));

/** DELETE /api/category-rules/learned: Xoa moi quy tac tu hoc */
export const clearLearned = asyncHandler(async (req, res) => {
  const result = await rules.clearLearnedRules(uid(req));
  return ok(res, result, `Đã xoá ${result.deleted} quy tắc tự học`);
});

/**
 * POST /api/category-rules/test: Thu mot mo ta: quy tac nao khop, ra danh muc nao
 * Thu 1 mo ta: quy tac nao khop, ra danh muc nao (khong ghi DB)
 */
export const test = asyncHandler(async (req, res) => {
  const match = await rules.matchCategoryRule(uid(req), req.body);
  const category = match
    ? await Category.findOne({ where: { id: match.categoryId, userId: uid(req) }, attributes: ["id", "name", "type", "icon", "color"] })
    : null;
  return ok(res, { match: match && category ? { ...match, category } : null });
});

/** POST /api/category-rules/apply: Ap dung quy tac cho giao dich chua co danh muc (co che do xem truoc) */
export const apply = asyncHandler(async (req, res) => {
  const result = await rules.applyRulesToUncategorized(uid(req), req.body);
  const message = result.dryRun
    ? `Sẽ phân loại ${result.updated}/${result.scanned} giao dịch`
    : `Đã phân loại ${result.updated}/${result.scanned} giao dịch chưa có danh mục`;
  return ok(res, result, message);
});
