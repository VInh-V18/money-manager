// @ts-check
/**
 * Tu phan loai giao dich theo quy tac:
 *   1. Quy tac nguoi dung tu dat (uu tien theo priority, roi pattern dai/cu the hon)
 *   2. Quy tac hoc duoc: moi lan nguoi dung chon danh muc cho 1 mo ta, he thong nho
 *      "mo ta nay -> danh muc nay" (lan chon moi nhat thang)
 * Dung chung cho: goi y khi nhap tay, nhap sao ke/CSV, nhap nhanh bang AI, webhook ngan hang.
 */
import { Op } from "sequelize";
import { Category, CategoryRule, Transaction } from "../models/index.js";
import { badRequest, notFoundError } from "../utils/errors.js";

export const MAX_USER_RULES = 200;
export const MAX_LEARNED_RULES = 500;
const CACHE_TTL_MS = 60_000;

/** Chuan hoa de so khop: chu thuong, bo dau, bo so va ky tu dac biet @param {unknown} text */
export const normalizeForMatch = (text) =>
  String(text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/[0-9]+/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Bo tu chi thoi gian ("tien dien thang 11" ~ "tien dien thang 12") - chi dung cho quy tac tu hoc @param {string} normalized */
const dropTimeWords = (normalized) =>
  normalized.replace(/\b(thang|ky|lan|ngay|nam|tuan)\b/g, " ").replace(/\s+/g, " ").trim();

export const LEARN_KEY_WORDS = 5;

/**
 * Khoa hoc tu mo ta: toi da 5 tu dau (da bo so + tu chi thoi gian). Qua ngan (< 3 ky tu) -> khong hoc.
 * Quy tac hoc duoc khop khi mo ta moi BAT DAU bang khoa nay.
 * @param {unknown} description
 */
export const learnKeyOf = (description) => {
  const words = dropTimeWords(normalizeForMatch(description)).split(" ").filter(Boolean).slice(0, LEARN_KEY_WORDS);
  const key = words.join(" ");
  return key.length >= 3 ? key.slice(0, 120) : null;
};

/** @typedef {{ id: number, categoryId: number, type: string, matchType: string, pattern: string, minAmount: number | null, maxAmount: number | null, walletId: number | null, priority: number, source: string }} RuleRow */

/** @type {Map<number, { rules: RuleRow[], until: number }>} */
const cache = new Map();
/** @param {number} userId */
export const invalidateRules = (userId) => cache.delete(userId);

/** @param {number} userId @returns {Promise<RuleRow[]>} */
const loadRules = async (userId) => {
  const hit = cache.get(userId);
  if (hit && hit.until > Date.now()) return hit.rules;
  /** @type {any[]} */
  const rows = await CategoryRule.findAll({
    where: { userId, isActive: true },
    attributes: ["id", "categoryId", "type", "matchType", "pattern", "minAmount", "maxAmount", "walletId", "priority", "source"],
    raw: true,
  });
  const rules = rows
    .map((r) => ({ ...r, minAmount: r.minAmount === null ? null : Number(r.minAmount), maxAmount: r.maxAmount === null ? null : Number(r.maxAmount) }))
    // nguoi dung truoc hoc duoc; priority nho truoc; pattern dai (cu the) truoc
    .sort((a, b) => (a.source === b.source ? 0 : a.source === "user" ? -1 : 1) || a.priority - b.priority || b.pattern.length - a.pattern.length || a.id - b.id);
  if (cache.size > 5000) cache.clear();
  cache.set(userId, { rules, until: Date.now() + CACHE_TTL_MS });
  return rules;
};

/**
 * @param {RuleRow} rule
 * @param {{ desc: string, full: string, loose?: string, type?: string | null, amount?: number | null, walletId?: number | null }} input
 *   desc: mo ta da chuan hoa (exact / starts_with); full: mo ta + ghi chu (contains); loose: mo ta bo tu chi thoi gian (quy tac hoc)
 */
const matches = (rule, { desc, full, loose = desc, type, amount, walletId }) => {
  if (type && rule.type !== type) return false;
  if (rule.walletId && Number(walletId) !== rule.walletId) return false;
  if (amount !== null && amount !== undefined) {
    if (rule.minAmount !== null && amount < rule.minAmount) return false;
    if (rule.maxAmount !== null && amount > rule.maxAmount) return false;
  } else if (rule.minAmount !== null || rule.maxAmount !== null) {
    return false;
  }
  const subject = rule.source === "learned" ? loose : desc;
  if (rule.matchType === "exact") return subject === rule.pattern;
  if (rule.matchType === "starts_with") return subject === rule.pattern || subject.startsWith(`${rule.pattern} `);
  // contains theo ranh gioi tu ("an" khong khop "bang")
  return ` ${full} `.includes(` ${rule.pattern} `);
};

/**
 * Tim quy tac khop dau tien.
 * @param {number} userId
 * @param {{ description?: string | null, note?: string | null, type?: string | null, amount?: number | string | null, walletId?: number | null }} input
 * @param {{ recordHit?: boolean }} [options]
 * @returns {Promise<{ ruleId: number, categoryId: number, type: string, source: string } | null>}
 */
export const matchCategoryRule = async (userId, input, { recordHit = false } = {}) => {
  const desc = normalizeForMatch(input.description);
  const full = input.note ? normalizeForMatch(`${input.description || ""} ${input.note}`) : desc;
  if (!full) return null;
  const loose = dropTimeWords(desc);
  const rules = await loadRules(userId);
  const amount = input.amount === null || input.amount === undefined || input.amount === "" ? null : Math.abs(Number(input.amount));
  const ctx = { desc, full, loose, type: input.type ?? null, amount, walletId: input.walletId ?? null };
  const candidates = rules.filter((r) => matches(r, ctx));
  if (!candidates.length) return null;
  // thu tu (sort on dinh -> giu thu tu priority/do dai trong cung hang):
  //   0. quy tac nguoi dung "dung bang" (ro rang nhat)
  //   1. dung mo ta nay nguoi dung da tung chon/sua -> lan chon gan nhat thang tu khoa chung
  //   2. quy tac nguoi dung con lai   3. quy tac hoc theo tien to
  /** @param {RuleRow} r */
  const rank = (r) => (r.source === "user" ? (r.matchType === "exact" ? 0 : 2) : r.pattern === loose ? 1 : 3);
  const rule = candidates.sort((a, b) => rank(a) - rank(b))[0];
  if (recordHit) await recordRuleHits(new Map([[rule.id, 1]]));
  return { ruleId: rule.id, categoryId: rule.categoryId, type: rule.type, source: rule.source };
};

/** Dem so lan quy tac duoc dung that (nhap sao ke, ap dung hang loat, webhook ngan hang) @param {Map<number, number>} hits */
export const recordRuleHits = async (hits) => {
  for (const [id, n] of hits) {
    await CategoryRule.update(
      { hitCount: CategoryRule.sequelize.literal(`hitCount + ${Math.max(1, Math.floor(n))}`), lastHitAt: new Date() },
      { where: { id } }
    ).catch(() => {});
  }
};

/**
 * Hoc tu lua chon cua nguoi dung (tao/sua giao dich co danh muc + mo ta).
 * Quy tac nguoi dung da khop dung danh muc -> khong can hoc. Lan chon moi nhat thang.
 * @param {number} userId
 * @param {{ description?: string | null, type: string, categoryId?: number | null }} tx
 */
export const learnFromTransaction = async (userId, tx) => {
  if (!tx.categoryId || !tx.description) return null;
  const key = learnKeyOf(tx.description);
  if (!key) return null;
  // quy tac nguoi dung tu dat da cho DUNG danh muc nay -> khong can hoc them
  const desc = normalizeForMatch(tx.description);
  const userRule = (await loadRules(userId)).find(
    (r) => r.source === "user" && matches({ ...r, minAmount: null, maxAmount: null, walletId: null }, { desc, full: desc, type: tx.type })
  );
  if (userRule && userRule.categoryId === tx.categoryId) return null;
  const existing = await CategoryRule.findOne({ where: { userId, source: "learned", type: tx.type, pattern: key } });
  if (existing) {
    if (existing.get("categoryId") !== tx.categoryId || !existing.get("isActive")) {
      await existing.update({ categoryId: tx.categoryId, isActive: true, hitCount: 0 });
      invalidateRules(userId);
    }
    return existing;
  }
  const count = await CategoryRule.count({ where: { userId, source: "learned" } });
  if (count >= MAX_LEARNED_RULES) {
    // bo quy tac hoc duoc it dung nhat / cu nhat
    const victim = await CategoryRule.findOne({ where: { userId, source: "learned" }, order: [["hitCount", "ASC"], ["updatedAt", "ASC"]] });
    await victim?.destroy();
  }
  const rule = await CategoryRule.create({
    userId,
    categoryId: tx.categoryId,
    type: tx.type,
    matchType: "starts_with",
    pattern: key,
    label: String(tx.description).slice(0, 120),
    priority: 1000,
    source: "learned",
  });
  invalidateRules(userId);
  return rule;
};

// ---------------------------------------------------------------- CRUD
/** @param {any} r */
const serialize = (r) => ({
  id: r.id,
  categoryId: r.categoryId,
  category: r.Category ? { id: r.Category.id, name: r.Category.name, icon: r.Category.icon, color: r.Category.color } : undefined,
  type: r.type,
  matchType: r.matchType,
  pattern: r.pattern,
  label: r.label,
  minAmount: r.minAmount === null ? null : Number(r.minAmount),
  maxAmount: r.maxAmount === null ? null : Number(r.maxAmount),
  walletId: r.walletId,
  priority: r.priority,
  source: r.source,
  isActive: r.isActive,
  hitCount: r.hitCount,
  lastHitAt: r.lastHitAt,
  createdAt: r.createdAt,
});

/** @param {number} userId @param {{ source?: string }} [filter] */
export const listRules = async (userId, { source } = {}) => {
  const rows = await CategoryRule.findAll({
    where: { userId, ...(source ? { source } : {}) },
    include: [{ model: Category, attributes: ["id", "name", "icon", "color"] }],
    order: [["source", "DESC"], ["priority", "ASC"], ["hitCount", "DESC"], ["id", "ASC"]],
  });
  return rows.map(serialize);
};

/**
 * @param {number} userId
 * @param {{ categoryId: number, pattern: string, matchType?: string, minAmount?: number | null, maxAmount?: number | null, walletId?: number | null, priority?: number, isActive?: boolean }} data
 */
const validateRuleInput = async (userId, data) => {
  const category = await Category.findOne({ where: { id: data.categoryId, userId } });
  if (!category) throw badRequest("Danh mục không hợp lệ");
  const pattern = normalizeForMatch(data.pattern);
  if (pattern.length < 2) throw badRequest("Từ khoá phải có ít nhất 2 chữ cái (không tính số, dấu)");
  if (data.minAmount != null && data.maxAmount != null && Number(data.minAmount) > Number(data.maxAmount)) {
    throw badRequest("Số tiền tối thiểu lớn hơn tối đa");
  }
  if (data.walletId) {
    const { Wallet } = await import("../models/index.js");
    const wallet = await Wallet.findOne({ where: { id: data.walletId, userId } });
    if (!wallet) throw badRequest("Ví không hợp lệ");
  }
  return { category, pattern };
};

/** @param {number} userId @param {any} data */
export const createRule = async (userId, data) => {
  const count = await CategoryRule.count({ where: { userId, source: "user" } });
  if (count >= MAX_USER_RULES) throw badRequest(`Tối đa ${MAX_USER_RULES} quy tắc`);
  const { category, pattern } = await validateRuleInput(userId, data);
  const rule = await CategoryRule.create({
    userId,
    categoryId: category.get("id"),
    type: category.get("type"),
    matchType: data.matchType || "contains",
    pattern,
    label: String(data.pattern).trim().slice(0, 120),
    minAmount: data.minAmount ?? null,
    maxAmount: data.maxAmount ?? null,
    walletId: data.walletId ?? null,
    priority: data.priority ?? 100,
    source: "user",
  });
  invalidateRules(userId);
  return serialize(await rule.reload({ include: [{ model: Category, attributes: ["id", "name", "icon", "color"] }] }));
};

/** @param {number} userId @param {number} id @param {any} data */
export const updateRule = async (userId, id, data) => {
  const rule = await CategoryRule.findOne({ where: { id, userId } });
  if (!rule) throw notFoundError("Không tìm thấy quy tắc");
  const wasLearned = rule.get("source") === "learned";
  if (wasLearned && (await CategoryRule.count({ where: { userId, source: "user" } })) >= MAX_USER_RULES) {
    throw badRequest(`Tối đa ${MAX_USER_RULES} quy tắc`);
  }
  const merged = {
    categoryId: data.categoryId ?? rule.get("categoryId"),
    // quy tac hoc duoc: giu khoa da rut gon (label la mo ta goc, dai hon khoa)
    pattern: data.pattern ?? (wasLearned ? rule.get("pattern") : rule.get("label") ?? rule.get("pattern")),
    minAmount: data.minAmount !== undefined ? data.minAmount : rule.get("minAmount"),
    maxAmount: data.maxAmount !== undefined ? data.maxAmount : rule.get("maxAmount"),
    walletId: data.walletId !== undefined ? data.walletId : rule.get("walletId"),
  };
  const { category, pattern } = await validateRuleInput(userId, /** @type {any} */ (merged));
  await rule.update({
    categoryId: category.get("id"),
    type: category.get("type"),
    pattern,
    label: String(merged.pattern).trim().slice(0, 120),
    matchType: data.matchType ?? rule.get("matchType"),
    minAmount: merged.minAmount,
    maxAmount: merged.maxAmount,
    walletId: merged.walletId,
    priority: data.priority ?? rule.get("priority"),
    isActive: data.isActive ?? rule.get("isActive"),
    // sua quy tac hoc duoc -> thanh quy tac cua nguoi dung
    source: "user",
  });
  invalidateRules(userId);
  return serialize(await rule.reload({ include: [{ model: Category, attributes: ["id", "name", "icon", "color"] }] }));
};

/** @param {number} userId @param {number} id */
export const deleteRule = async (userId, id) => {
  const deleted = await CategoryRule.destroy({ where: { id, userId } });
  if (!deleted) throw notFoundError("Không tìm thấy quy tắc");
  invalidateRules(userId);
  return { deleted: true };
};

/** Xoa het quy tac hoc duoc (lam lai tu dau) @param {number} userId */
export const clearLearnedRules = async (userId) => {
  const deleted = await CategoryRule.destroy({ where: { userId, source: "learned" } });
  invalidateRules(userId);
  return { deleted };
};

/**
 * Ap dung quy tac cho giao dich CHUA co danh muc (khong ghi de lua chon cua nguoi dung).
 * @param {number} userId
 * @param {{ fromDate?: string, toDate?: string, dryRun?: boolean }} [options]
 */
export const applyRulesToUncategorized = async (userId, { fromDate, toDate, dryRun = false } = {}) => {
  /** @type {any} */
  const where = { userId, categoryId: null };
  if (fromDate || toDate) {
    where.transactionDate = {};
    if (fromDate) where.transactionDate[Op.gte] = fromDate;
    if (toDate) where.transactionDate[Op.lte] = toDate;
  }
  const rows = await Transaction.findAll({ where, attributes: ["id", "description", "note", "type", "amount", "walletId"], limit: 5000 });
  /** @type {Map<number, number[]>} */
  const byCategory = new Map();
  /** @type {Map<number, number>} */
  const hits = new Map();
  for (const tx of /** @type {any[]} */ (rows)) {
    if (!tx.description && !tx.note) continue;
    const match = await matchCategoryRule(userId, { description: tx.description, note: tx.note, type: tx.type, amount: tx.amount, walletId: tx.walletId });
    if (!match) continue;
    const ids = byCategory.get(match.categoryId) || [];
    ids.push(tx.id);
    byCategory.set(match.categoryId, ids);
    hits.set(match.ruleId, (hits.get(match.ruleId) || 0) + 1);
  }
  let updated = 0;
  if (dryRun) {
    for (const ids of byCategory.values()) updated += ids.length;
    return { scanned: rows.length, updated, dryRun };
  }
  for (const [categoryId, ids] of byCategory) {
    // categoryId: null trong where -> khong ghi de giao dich vua duoc gan danh muc o noi khac
    const [count] = await Transaction.update({ categoryId }, { where: { id: { [Op.in]: ids }, userId, categoryId: null } });
    updated += count;
  }
  await recordRuleHits(hits);
  return { scanned: rows.length, updated, dryRun };
};
