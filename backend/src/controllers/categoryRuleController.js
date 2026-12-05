import { asyncHandler } from "../utils/asyncHandler.js";
import { created, ok } from "../utils/response.js";
import * as rules from "../services/categoryRuleService.js";
import { Category } from "../models/index.js";

const uid = (req) => req.user.id;

export const list = asyncHandler(async (req, res) => ok(res, { rules: await rules.listRules(uid(req), { source: req.query.source }) }));

export const create = asyncHandler(async (req, res) => created(res, { rule: await rules.createRule(uid(req), req.body) }, "Đã thêm quy tắc"));

export const update = asyncHandler(async (req, res) =>
  ok(res, { rule: await rules.updateRule(uid(req), Number(req.params.id), req.body) }, "Đã cập nhật quy tắc")
);

export const remove = asyncHandler(async (req, res) => ok(res, await rules.deleteRule(uid(req), Number(req.params.id)), "Đã xoá quy tắc"));

export const clearLearned = asyncHandler(async (req, res) => {
  const result = await rules.clearLearnedRules(uid(req));
  return ok(res, result, `Đã xoá ${result.deleted} quy tắc tự học`);
});

/** Thu 1 mo ta: quy tac nao khop, ra danh muc nao (khong ghi DB) */
export const test = asyncHandler(async (req, res) => {
  const match = await rules.matchCategoryRule(uid(req), req.body);
  const category = match
    ? await Category.findOne({ where: { id: match.categoryId, userId: uid(req) }, attributes: ["id", "name", "type", "icon", "color"] })
    : null;
  return ok(res, { match: match && category ? { ...match, category } : null });
});

export const apply = asyncHandler(async (req, res) => {
  const result = await rules.applyRulesToUncategorized(uid(req), req.body);
  const message = result.dryRun
    ? `Sẽ phân loại ${result.updated}/${result.scanned} giao dịch`
    : `Đã phân loại ${result.updated}/${result.scanned} giao dịch chưa có danh mục`;
  return ok(res, result, message);
});
