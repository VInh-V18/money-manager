/**
 * Truy van danh sach giao dich: bo loc, tim kiem, phan trang offset hoac keyset (cursor).
 * Tach khoi controller de moi noi (API, AI tool, bot) loc giao dich cung 1 cach.
 */
import { Op, col, fn, where as sqlWhere, literal } from "sequelize";
import { Transaction, Wallet, Category } from "../models/index.js";
import { badRequest } from "../utils/errors.js";
import { escapeLike } from "../utils/sanitize.js";
import { loadCategoryDescendants } from "./budgetService.js";

/**
 * Bo loc (da validate o transactionValidation) -> where Sequelize. Loc danh muc cha lay ca danh muc con.
 * @param {number} userId
 * @param {Record<string, any>} filters
 */
export const buildTransactionListWhere = async (
  userId,
  { type, walletId, categoryId, fromDate, toDate, minAmount, maxAmount, search, tag, hasReceipt }
) => {
  const where = { userId };
  if (type) where.type = type;
  if (walletId) where.walletId = walletId;
  if (categoryId) {
    // loc theo danh muc cha thi lay ca danh muc con (giong cach tinh ngan sach/bao cao)
    const descendants = await loadCategoryDescendants(userId);
    where.categoryId = { [Op.in]: descendants.get(Number(categoryId)) || [Number(categoryId)] };
  }
  if (fromDate || toDate) {
    where.transactionDate = {};
    if (fromDate) where.transactionDate[Op.gte] = fromDate;
    if (toDate) where.transactionDate[Op.lte] = toDate;
  }
  if (minAmount !== undefined || maxAmount !== undefined) {
    where.amount = {};
    if (minAmount !== undefined) where.amount[Op.gte] = minAmount;
    if (maxAmount !== undefined) where.amount[Op.lte] = maxAmount;
  }
  if (search) {
    const safeSearch = escapeLike(search);
    where[Op.or] = [
      { description: { [Op.like]: `%${safeSearch}%` } },
      { note: { [Op.like]: `%${safeSearch}%` } },
    ];
  }
  if (hasReceipt !== undefined) {
    where.receiptUrl = hasReceipt ? { [Op.ne]: null } : null;
  }
  if (tag) {
    where[Op.and] = [
      ...(where[Op.and] || []),
      // duong dan JSON phai la literal: Sequelize doi "$" trong tham so fn() thanh "$$"
      sqlWhere(fn("JSON_SEARCH", col("metadata"), "one", tag, null, literal("'$.tags[*]'")), {
        [Op.ne]: null,
      }),
    ];
  }
  return where;
};

// ===== Phan trang keyset (cursor) =====
const encodeCursor = (payload) => Buffer.from(JSON.stringify(payload)).toString("base64url");
/** Giai ma con tro phan trang; sai dinh dang -> null (coi nhu trang dau) */
const decodeCursor = (raw) => {
  try {
    const c = JSON.parse(Buffer.from(String(raw), "base64url").toString("utf8"));
    if (!c || !Number.isInteger(c.id) || c.v === undefined || c.v === null) return null;
    return c;
  } catch {
    return null;
  }
};

/**
 * Trang ke tiep sau ban ghi cuoi cua trang truoc: (cot sap xep, id) < (v, id) voi chieu giam.
 * Khong dung OFFSET (cham dan khi cuon sau) va chi dem tong o trang dau.
 */
export const listByCursor = async ({ where, include, sortBy, sortDir, limit, cursor }) => {
  const dir = sortDir === "asc" ? "ASC" : "DESC";
  const op = sortDir === "asc" ? Op.gt : Op.lt;
  let keyset = null;
  if (cursor) {
    const c = decodeCursor(cursor);
    if (!c || c.s !== sortBy || c.d !== sortDir) throw badRequest("Cursor không hợp lệ hoặc cách sắp xếp đã đổi");
    const value = sortBy === "createdAt" ? new Date(c.v) : c.v;
    keyset = { [Op.or]: [{ [sortBy]: { [op]: value } }, { [sortBy]: value, id: { [op]: c.id } }] };
  }
  const rows = await Transaction.findAll({
    where: keyset ? { [Op.and]: [where, keyset] } : where,
    order: [
      [sortBy, dir],
      ["id", dir],
    ],
    limit: limit + 1,
    include,
  });
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  const lastValue = last ? last.get(sortBy) : null;
  const nextCursor =
    hasMore && last
      ? encodeCursor({ s: sortBy, d: sortDir, v: lastValue instanceof Date ? lastValue.toISOString() : lastValue, id: last.id })
      : null;
  const total = cursor ? undefined : await Transaction.count({ where });
  return { items, pagination: { mode: "cursor", limit, hasMore, nextCursor, ...(total !== undefined ? { total } : {}) } };
};

/**
 * 1 trang danh sach giao dich theo bo loc.
 * paginate=cursor (hoac co cursor) -> keyset, khong thi offset theo page.
 */
export const listTransactionsPage = async (userId, query) => {
  const { page, limit, sortBy, sortDir, paginate, cursor } = query;
  const where = await buildTransactionListWhere(userId, query);
  const include = [
    { model: Wallet, attributes: ["id", "name", "icon", "color", "type", "currency"] },
    { model: Category, attributes: ["id", "name", "icon", "color", "type"] },
  ];

  if (paginate === "cursor" || cursor) {
    return listByCursor({ where, include, sortBy, sortDir, limit, cursor });
  }

  const { rows, count } = await Transaction.findAndCountAll({
    where,
    order: [
      [sortBy, sortDir.toUpperCase()],
      ["createdAt", "DESC"],
    ],
    limit,
    offset: (page - 1) * limit,
    include,
  });

  return {
    items: rows,
    pagination: {
      page,
      limit,
      total: count,
      totalPages: Math.ceil(count / limit),
    },
  };
};

/** Giao dich moi nhat (dashboard) */
export const listRecentTransactions = (userId, limit) =>
  Transaction.findAll({
    where: { userId },
    order: [
      ["transactionDate", "DESC"],
      ["createdAt", "DESC"],
    ],
    limit,
    include: [
      { model: Wallet, attributes: ["id", "name", "icon", "color", "currency"] },
      { model: Category, attributes: ["id", "name", "icon", "color"] },
    ],
  });

/** Tim theo mo ta / ghi chu (toi da 50 ket qua) */
export const searchTransactionsByText = (userId, text) => {
  const q = escapeLike(text);
  if (!q) return Promise.resolve([]);
  return Transaction.findAll({
    where: {
      userId,
      [Op.or]: [
        { description: { [Op.like]: `%${q}%` } },
        { note: { [Op.like]: `%${q}%` } },
      ],
    },
    limit: 50,
    order: [["transactionDate", "DESC"]],
    include: [
      { model: Wallet, attributes: ["id", "name", "icon", "color", "currency"] },
      { model: Category, attributes: ["id", "name", "icon", "color"] },
    ],
  });
};
