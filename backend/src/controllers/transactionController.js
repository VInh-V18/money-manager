import crypto from "crypto";
import { Op, col, fn, where as sqlWhere, literal } from "sequelize";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ok, created } from "../utils/response.js";
import { notFoundError, forbiddenError, badRequest, conflictError } from "../utils/errors.js";
import { escapeLike } from "../utils/sanitize.js";
import { Transaction, Wallet, Category, User } from "../models/index.js";
import { getWalletAccess, notifyWalletChanged, requireWalletEditor } from "../services/sharedWalletService.js";
import {
  createTransactionWithBalance,
  updateTransactionWithBalance,
  deleteTransactionWithBalance,
  restoreTransactionWithBalance,
} from "../services/transactionService.js";
import { writeActivityLog } from "../services/activityLogService.js";
import { loadCategoryDescendants } from "../services/budgetService.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { mulMoney } from "../utils/money.js";
import { saveUploadedImage, detectImageMime, assertOwnReceiptUrl } from "../services/fileService.js";
import { learnFromTransaction } from "../services/categoryRuleService.js";
import { logger } from "../utils/logger.js";

/**
 * Hoc "mo ta -> danh muc" tu lua chon cua chu so (khong de thanh vien vi chia se lam lech quy tac
 * cua chu). Loi o day khong duoc lam hong request tao/sua giao dich.
 */
const learnCategoryChoice = async (book, tx) => {
  if (book.isMember || !tx?.categoryId || !tx.description) return;
  try {
    await learnFromTransaction(book.ownerId, { description: tx.description, type: tx.type, categoryId: tx.categoryId });
  } catch (err) {
    logger.warn(`[category-rules] Không học được quy tắc từ giao dịch ${tx.id}: ${err.message}`);
  }
};

const transactionInclude = [
  { model: Wallet },
  { model: Category },
  { model: User, as: "createdBy", attributes: ["id", "displayName"] },
];

/**
 * "So" ma giao dich thuoc ve: vi cua minh -> so cua minh; vi chia se (quyen editor)
 * -> so cua chu vi, ghi nhan nguoi tao (createdByUserId). Viewer -> 403.
 */
const resolveBookForWallet = async (req, walletId) => {
  if (!walletId) return { ownerId: req.user.id, isMember: false };
  const { wallet, role } = await requireWalletEditor(req.user.id, walletId);
  return { ownerId: wallet.userId, isMember: role !== "owner" };
};

/** Giao dich da co: chu so hoac thanh vien editor cua vi chua giao dich */
const resolveBookForTransaction = async (req, tx, { write = true } = {}) => {
  if (tx.userId === req.user.id) return { ownerId: req.user.id, isMember: false };
  let access;
  try {
    access = await getWalletAccess(req.user.id, tx.walletId);
  } catch {
    throw forbiddenError(); // khong lo su ton tai giao dich cua nguoi khac
  }
  if (access.wallet.userId !== tx.userId) throw forbiddenError();
  if (write && access.role === "viewer") throw forbiddenError("Bạn chỉ có quyền xem ví này");
  return { ownerId: tx.userId, isMember: true };
};

const getIdempotencyKey = (req, bodyKey) => {
  const headerKey = req.get("Idempotency-Key") || req.get("x-idempotency-key");
  const value = bodyKey || headerKey;
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

const assertValidIdempotencyKey = (key) => {
  if (!key) return;
  if (key.length < 8 || key.length > 100 || !/^[a-zA-Z0-9:_-]+$/.test(key)) {
    throw badRequest("Idempotency key không hợp lệ");
  }
};

const buildTransactionChecksum = (userId, data) => {
  const payload = {
    userId,
    walletId: Number(data.walletId),
    categoryId: data.categoryId ? Number(data.categoryId) : null,
    type: data.type,
    subType: data.subType || "regular",
    amount: Number(data.amount).toFixed(2),
    description: data.description || "",
    note: data.note || "",
    transactionDate: data.transactionDate,
    transactionTime: data.transactionTime || null,
    receiptUrl: data.receiptUrl || null,
    metadata: data.metadata || null,
  };
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");
};

// ===== Phan trang keyset (cursor) =====
const encodeCursor = (payload) => Buffer.from(JSON.stringify(payload)).toString("base64url");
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
const listByCursor = async ({ where, include, sortBy, sortDir, limit, cursor }) => {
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

// ===== Liet ke voi filter + pagination =====
export const listTransactions = asyncHandler(async (req, res) => {
  const {
    page,
    limit,
    type,
    walletId,
    categoryId,
    fromDate,
    toDate,
    minAmount,
    maxAmount,
    search,
    tag,
    hasReceipt,
    sortBy,
    sortDir,
    paginate,
    cursor,
  } = req.query;

  const where = { userId: req.user.id };
  if (type) where.type = type;
  if (walletId) where.walletId = walletId;
  if (categoryId) {
    // loc theo danh muc cha thi lay ca danh muc con (giong cach tinh ngan sach/bao cao)
    const descendants = await loadCategoryDescendants(req.user.id);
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

  const include = [
    { model: Wallet, attributes: ["id", "name", "icon", "color", "type", "currency"] },
    { model: Category, attributes: ["id", "name", "icon", "color", "type"] },
  ];

  if (paginate === "cursor" || cursor) {
    return ok(res, await listByCursor({ where, include, sortBy, sortDir, limit, cursor }));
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

  return ok(res, {
    items: rows,
    pagination: {
      page,
      limit,
      total: count,
      totalPages: Math.ceil(count / limit),
    },
  });
});

export const getRecentTransactions = asyncHandler(async (req, res) => {
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
  const items = await Transaction.findAll({
    where: { userId: req.user.id },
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
  return ok(res, { items });
});

export const searchTransactions = asyncHandler(async (req, res) => {
  const q = escapeLike(req.query.q);
  if (!q) return ok(res, { items: [] });
  const items = await Transaction.findAll({
    where: {
      userId: req.user.id,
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
  return ok(res, { items });
});

export const getTransaction = asyncHandler(async (req, res) => {
  const tx = await Transaction.findByPk(req.params.id, {
    include: [{ model: Wallet }, { model: Category }],
  });
  if (!tx) throw notFoundError("Không tìm thấy giao dịch");
  await resolveBookForTransaction(req, tx, { write: false });
  return ok(res, { transaction: tx });
});

export const uploadTransactionReceipt = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw badRequest("Vui lòng chọn ảnh hóa đơn");
  }
  const { url } = await saveUploadedImage(req.user.id, "receipt", req.file);
  return ok(res, { receiptUrl: url }, "Đã tải ảnh hóa đơn");
});

export const scanReceiptOcr = asyncHandler(async (req, res) => {
  if (!req.file) throw badRequest("Vui lòng chọn ảnh hóa đơn");
  const { scanReceiptOcrService } = await import("../services/aiService.js");
  const mimeType = detectImageMime(req.file.buffer);
  if (!mimeType) throw badRequest("File không phải ảnh hợp lệ (JPEG, PNG, GIF, WebP)");
  const result = await scanReceiptOcrService(req.file.buffer, mimeType);
  return ok(res, result, "Đã phân tích hóa đơn");
});

export const listDeletedTransactions = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const { rows, count } = await Transaction.findAndCountAll({
    where: {
      userId: req.user.id,
      deletedAt: { [Op.ne]: null },
    },
    paranoid: false,
    order: [["deletedAt", "DESC"]],
    limit,
    offset: (page - 1) * limit,
    include: transactionInclude,
  });

  return ok(res, {
    items: rows,
    pagination: {
      page,
      limit,
      total: count,
      totalPages: Math.ceil(count / limit),
    },
  });
});

// ===== Helper: validate danh muc thuoc user + dung loai =====
const assertCategoryMatches = async (userId, categoryId, type) => {
  if (!categoryId) return;
  const cat = await Category.findByPk(categoryId);
  if (!cat || cat.userId !== userId) {
    throw badRequest("Danh mục không hợp lệ");
  }
  if (cat.type !== type) {
    throw badRequest(
      `Danh mục "${cat.name}" là ${cat.type === "income" ? "thu" : "chi"}, không khớp với loại giao dịch`
    );
  }
};

const findByIdempotencyKey = (userId, idempotencyKey) =>
  Transaction.findOne({
    where: { userId, idempotencyKey },
    include: transactionInclude,
  });

/**
 * Idempotency key trung: chi tra lai giao dich neu dung la lan gui lai cua CHINH request do
 * (cung vi, cung nguoi tao). So chung (vi chia se) co nhieu nguoi ghi -> khong de thanh vien
 * dung key cua nguoi khac de doc giao dich o vi ho khong co quyen.
 */
const replayOrConflict = (existing, req, walletId) => {
  const creatorId = existing.createdByUserId ?? existing.userId;
  if (Number(existing.walletId) !== Number(walletId) || creatorId !== req.user.id) {
    throw conflictError("Idempotency key này đã được dùng cho một giao dịch khác");
  }
  return existing;
};

// ===== Tao giao dich (logic chinh) =====
export const createTransaction = asyncHandler(async (req, res) => {
  const { allowNegative, idempotencyKey: bodyIdempotencyKey, ...data } = req.body;
  const idempotencyKey = getIdempotencyKey(req, bodyIdempotencyKey);
  assertValidIdempotencyKey(idempotencyKey);

  const book = await resolveBookForWallet(req, data.walletId);
  if (idempotencyKey) {
    const existing = await findByIdempotencyKey(book.ownerId, idempotencyKey);
    if (existing) {
      return ok(res, { transaction: replayOrConflict(existing, req, data.walletId), idempotent: true }, "Giao dịch đã tồn tại");
    }
  }

  data.idempotencyKey = idempotencyKey;
  data.checksum = buildTransactionChecksum(book.ownerId, data);
  if (book.isMember) data.createdByUserId = req.user.id;
  // vi chia se: danh muc thuoc chu vi
  await assertCategoryMatches(book.ownerId, data.categoryId, data.type);
  await assertOwnReceiptUrl(req.user.id, data.receiptUrl);

  let tx;
  try {
    tx = await withTransaction(async (dbTx) => {
      const createdTx = await createTransactionWithBalance(book.ownerId, data, dbTx, {
        allowNegative,
        enforceBudget: true,
      });
      await writeActivityLog({
        userId: req.user.id,
        action: "create",
        entityType: "transaction",
        entityId: createdTx.id,
        payload: { newValue: createdTx.toJSON() },
        ipAddress: req.ip,
        transaction: dbTx,
      });
      return createdTx;
    });
  } catch (err) {
    // 2 request cung idempotency key chay dong thoi: request thua bi unique index
    // chan lai -> tra ve giao dich da tao thay vi bao loi
    if (idempotencyKey && err.name === "SequelizeUniqueConstraintError") {
      const existing = await findByIdempotencyKey(book.ownerId, idempotencyKey);
      if (existing) {
        return ok(res, { transaction: replayOrConflict(existing, req, data.walletId), idempotent: true }, "Giao dịch đã tồn tại");
      }
    }
    throw err;
  }

  const full = await Transaction.findByPk(tx.id, { include: transactionInclude });
  await learnCategoryChoice(book, full);
  await notifyWalletChanged([tx.walletId], { entity: "transaction", action: "create", ids: [tx.id] });
  return created(res, { transaction: full }, "Tạo giao dịch thành công");
});

// ===== Sua giao dich =====
export const updateTransaction = asyncHandler(async (req, res) => {
  const current = await Transaction.findByPk(req.params.id);
  if (!current) throw notFoundError("Không tìm thấy giao dịch");
  const book = await resolveBookForTransaction(req, current);

  const { allowNegative, ...data } = req.body;
  if (book.isMember && data.walletId !== undefined && Number(data.walletId) !== Number(current.walletId)) {
    throw badRequest("Thành viên không thể chuyển giao dịch sang ví khác");
  }
  if (data.walletId !== undefined && Number(data.walletId) !== Number(current.walletId)) {
    // chu so chi chuyen sang vi cua chinh minh
    const target = await Wallet.findOne({ where: { id: data.walletId, userId: book.ownerId } });
    if (!target) throw forbiddenError("Ví không thuộc về bạn");
  }
  const newType = data.type ?? current.type;
  // doi loai thu/chi ma khong doi danh muc -> danh muc cu phai van khop
  const categoryToCheck =
    data.categoryId !== undefined ? data.categoryId : data.type ? current.categoryId : null;
  await assertCategoryMatches(book.ownerId, categoryToCheck, newType);
  if (data.receiptUrl !== undefined && data.receiptUrl !== current.receiptUrl) {
    await assertOwnReceiptUrl(req.user.id, data.receiptUrl);
  }

  await withTransaction(async (dbTx) => {
    const { transaction, oldValue } = await updateTransactionWithBalance(
      book.ownerId,
      current.id,
      data,
      dbTx,
      { allowNegative, enforceBudget: true }
    );
    await writeActivityLog({
      userId: req.user.id,
      action: "update",
      entityType: "transaction",
      entityId: transaction.id,
      payload: { oldValue, newValue: transaction.toJSON() },
      ipAddress: req.ip,
      transaction: dbTx,
    });
  });

  const full = await Transaction.findByPk(current.id, { include: transactionInclude });
  // sua danh muc / mo ta = nguoi dung "day" lai he thong
  if (full.categoryId !== current.categoryId || full.description !== current.description) {
    await learnCategoryChoice(book, full);
  }
  await notifyWalletChanged([current.walletId, full.walletId], { entity: "transaction", action: "update", ids: [current.id] });
  return ok(res, { transaction: full }, "Cập nhật giao dịch thành công");
});

// ===== Xoa giao dich =====
export const deleteTransaction = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const current = await Transaction.findByPk(id);
  if (!current) throw notFoundError("Không tìm thấy giao dịch");
  const book = await resolveBookForTransaction(req, current);
  await withTransaction(async (dbTx) => {
    const { oldValue } = await deleteTransactionWithBalance(book.ownerId, id, dbTx);
    await writeActivityLog({
      userId: req.user.id,
      action: "delete",
      entityType: "transaction",
      entityId: id,
      payload: { oldValue },
      ipAddress: req.ip,
      transaction: dbTx,
    });
  });
  await notifyWalletChanged([current.walletId], { entity: "transaction", action: "delete", ids: [id] });
  return ok(res, null, "Đã xóa giao dịch và hoàn tác số dư");
});

// ===== Xoa nhieu giao dich =====
export const deleteTransactionsBulk = asyncHandler(async (req, res) => {
  const ids = [...new Set(req.body.ids.map(Number))].sort((a, b) => a - b);
  const count = await Transaction.count({
    where: { id: { [Op.in]: ids }, userId: req.user.id },
  });
  if (count !== ids.length) {
    throw badRequest("Một số giao dịch không tồn tại hoặc không thuộc về bạn");
  }

  await withTransaction(async (dbTx) => {
    for (const id of ids) {
      const { oldValue } = await deleteTransactionWithBalance(req.user.id, id, dbTx);
      await writeActivityLog({
        userId: req.user.id,
        action: "delete",
        entityType: "transaction",
        entityId: id,
        payload: { oldValue, bulk: true },
        ipAddress: req.ip,
        transaction: dbTx,
      });
    }
  });

  return ok(
    res,
    { deletedCount: ids.length },
    `Đã xóa ${ids.length} giao dịch và hoàn tác số dư`
  );
});

export const restoreTransaction = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  await withTransaction(async (dbTx) => {
    const { transaction, oldValue } = await restoreTransactionWithBalance(req.user.id, id, dbTx);
    await writeActivityLog({
      userId: req.user.id,
      action: "restore",
      entityType: "transaction",
      entityId: id,
      payload: { oldValue, newValue: transaction.toJSON() },
      ipAddress: req.ip,
      transaction: dbTx,
    });
  });

  const full = await Transaction.findByPk(id, { include: transactionInclude });
  return ok(res, { transaction: full }, "Đã khôi phục giao dịch");
});

// ===== Helper: thu nhap theo ngay =====
export const createDailyWage = asyncHandler(async (req, res) => {
  const { walletId, categoryId, dailyRate, numberOfDays, startDate, description } = req.body;
  await assertCategoryMatches(req.user.id, categoryId, "income");
  const totalAmount = mulMoney(dailyRate, numberOfDays);

  const tx = await withTransaction((dbTx) =>
    createTransactionWithBalance(
      req.user.id,
      {
        walletId,
        categoryId,
        type: "income",
        subType: "daily_wage",
        amount: totalAmount,
        description: description || `Công nhật ${numberOfDays} ngày`,
        transactionDate: startDate,
        metadata: { dailyRate, numberOfDays, startDate },
      },
      dbTx
    )
  );

  return created(res, { transaction: tx }, "Đã ghi nhận thu nhập theo ngày");
});

// ===== Helper: thu nhap theo gio =====
export const createHourlyWage = asyncHandler(async (req, res) => {
  const { walletId, categoryId, hourlyRate, numberOfHours, workDate, shift, description } = req.body;
  await assertCategoryMatches(req.user.id, categoryId, "income");
  const totalAmount = mulMoney(hourlyRate, numberOfHours);

  const tx = await withTransaction((dbTx) =>
    createTransactionWithBalance(
      req.user.id,
      {
        walletId,
        categoryId,
        type: "income",
        subType: "hourly_wage",
        amount: totalAmount,
        description: description || `Làm ${numberOfHours}h`,
        transactionDate: workDate,
        metadata: { hourlyRate, numberOfHours, shift },
      },
      dbTx
    )
  );

  return created(res, { transaction: tx }, "Đã ghi nhận thu nhập theo giờ");
});
