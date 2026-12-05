/**
 * Xu ly request /api/transactions: tao / sua / xoa / khoi phuc giao dich (kem cap nhat so du vi trong cung
 * transaction DB), danh sach, tim kiem, thung rac, anh hoa don, thu nhap theo ngay / gio.
 * Vi chia se: thanh vien quyen editor ghi vao "so" cua chu vi (userId = chu vi, createdByUserId = nguoi ghi).
 */

import crypto from "crypto";
import { Op } from "sequelize";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ok, created } from "../utils/response.js";
import { notFoundError, forbiddenError, badRequest, conflictError } from "../utils/errors.js";
import { Transaction, Wallet, Category, User } from "../models/index.js";
import { getWalletAccess, notifyWalletChanged, requireWalletEditor } from "../services/sharedWalletService.js";
import {
  createTransactionWithBalance,
  updateTransactionWithBalance,
  deleteTransactionWithBalance,
  restoreTransactionWithBalance,
} from "../services/transactionService.js";
import { writeActivityLog } from "../services/activityLogService.js";
import { listRecentTransactions, listTransactionsPage, searchTransactionsByText } from "../services/transactionQueryService.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { mulMoney } from "../utils/money.js";
import { saveUploadedImage, detectImageMime, assertOwnReceiptUrl } from "../services/fileService.js";
import { learnFromTransaction } from "../services/categoryRuleService.js";
import { logger } from "../utils/logger.js";
import { scanReceiptOcrService } from "../ai/receiptOcr.js";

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

// Tra giao dich kem vi, danh muc va nguoi tao (frontend hien ngay khong can goi them)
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

/** Khoa chong tao trung lay tu body hoac header Idempotency-Key (app offline gui lai khi co mang) */
const getIdempotencyKey = (req, bodyKey) => {
  const headerKey = req.get("Idempotency-Key") || req.get("x-idempotency-key");
  const value = bodyKey || headerKey;
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

/** 8-100 ky tu chu / so / : _ - (cung quy tac voi schema zod) */
const assertValidIdempotencyKey = (key) => {
  if (!key) return;
  if (key.length < 8 || key.length > 100 || !/^[a-zA-Z0-9:_-]+$/.test(key)) {
    throw badRequest("Idempotency key không hợp lệ");
  }
};

/** Dau van tay SHA-256 cua noi dung giao dich: phat hien giao dich trung lap (nhap sao ke, webhook ngan hang) */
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

// ===== Danh sach / tim kiem (logic truy van o transactionQueryService) =====
/** GET /api/transactions: Danh sach giao dich (loc, phan trang) */
export const listTransactions = asyncHandler(async (req, res) => ok(res, await listTransactionsPage(req.user.id, req.query)));

/** GET /api/transactions/recent: Giao dich gan day */
export const getRecentTransactions = asyncHandler(async (req, res) => {
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
  return ok(res, { items: await listRecentTransactions(req.user.id, limit) });
});

/** GET /api/transactions/search: Tim giao dich */
export const searchTransactions = asyncHandler(async (req, res) =>
  ok(res, { items: await searchTransactionsByText(req.user.id, req.query.q) })
);

/** GET /api/transactions/:id: Chi tiet giao dich */
export const getTransaction = asyncHandler(async (req, res) => {
  const tx = await Transaction.findByPk(req.params.id, {
    include: [{ model: Wallet }, { model: Category }],
  });
  if (!tx) throw notFoundError("Không tìm thấy giao dịch");
  await resolveBookForTransaction(req, tx, { write: false });
  return ok(res, { transaction: tx });
});

/** POST /api/transactions/receipt: Tai anh hoa don */
export const uploadTransactionReceipt = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw badRequest("Vui lòng chọn ảnh hóa đơn");
  }
  const { url } = await saveUploadedImage(req.user.id, "receipt", req.file);
  return ok(res, { receiptUrl: url }, "Đã tải ảnh hóa đơn");
});

/** POST /api/transactions/receipt/ocr: Doc hoa don bang AI */
export const scanReceiptOcr = asyncHandler(async (req, res) => {
  if (!req.file) throw badRequest("Vui lòng chọn ảnh hóa đơn");
  const mimeType = detectImageMime(req.file.buffer);
  if (!mimeType) throw badRequest("File không phải ảnh hợp lệ (JPEG, PNG, GIF, WebP)");
  const result = await scanReceiptOcrService(req.file.buffer, mimeType);
  return ok(res, result, "Đã phân tích hóa đơn");
});

/** GET /api/transactions/trash: Thung rac giao dich */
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

/** Giao dich da tao bang khoa chong trung nay (neu co) */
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
/** POST /api/transactions: Tao giao dich (Idempotency-Key chong tao trung) */
export const createTransaction = asyncHandler(async (req, res) => {
  const { allowNegative, idempotencyKey: bodyIdempotencyKey, ...data } = req.body;
  const idempotencyKey = getIdempotencyKey(req, bodyIdempotencyKey);
  assertValidIdempotencyKey(idempotencyKey);

  // So ghi vao: cua minh, hoac cua chu vi neu day la vi chia se (can quyen editor)
  const book = await resolveBookForWallet(req, data.walletId);
  // Gui lai cung khoa (mang chap chon, app offline dong bo lai) -> tra giao dich da tao, khong tao them
  if (idempotencyKey) {
    const existing = await findByIdempotencyKey(book.ownerId, idempotencyKey);
    if (existing) {
      return ok(res, { transaction: replayOrConflict(existing, req, data.walletId), idempotent: true }, "Giao dịch đã tồn tại");
    }
  }

  data.idempotencyKey = idempotencyKey;
  // Luu kem khoa chong trung va dau van tay de lan sau doi chieu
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

  // Doc lai kem vi / danh muc; hoc quy tac phan loai; bao thiet bi khac va thanh vien vi chung tai lai
  const full = await Transaction.findByPk(tx.id, { include: transactionInclude });
  await learnCategoryChoice(book, full);
  await notifyWalletChanged([tx.walletId], { entity: "transaction", action: "create", ids: [tx.id] });
  return created(res, { transaction: full }, "Tạo giao dịch thành công");
});

// ===== Sua giao dich =====
/** PUT /api/transactions/:id: Sua giao dich */
export const updateTransaction = asyncHandler(async (req, res) => {
  const current = await Transaction.findByPk(req.params.id);
  if (!current) throw notFoundError("Không tìm thấy giao dịch");
  const book = await resolveBookForTransaction(req, current);

  // allowNegative: nguoi dung da dong y de so du am (vd chi bang the tin dung)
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
/** DELETE /api/transactions/:id: Xoa giao dich (vao thung rac) */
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
/** DELETE /api/transactions/bulk: Xoa nhieu giao dich */
export const deleteTransactionsBulk = asyncHandler(async (req, res) => {
  // Bo trung va sap xep tang dan: moi request khoa ban ghi theo cung thu tu -> tranh deadlock
  const ids = [...new Set(req.body.ids.map(Number))].sort((a, b) => a - b);
  const count = await Transaction.count({
    where: { id: { [Op.in]: ids }, userId: req.user.id },
  });
  // Tat ca phai la giao dich cua minh; thieu 1 cai la tu choi ca lo (khong xoa nua chung)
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

/** POST /api/transactions/:id/restore: Khoi phuc giao dich tu thung rac */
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
/** POST /api/transactions/daily-wage: Ghi luong theo ngay */
export const createDailyWage = asyncHandler(async (req, res) => {
  const { walletId, categoryId, dailyRate, numberOfDays, startDate, description } = req.body;
  await assertCategoryMatches(req.user.id, categoryId, "income");
  // Tong tien = don gia x so ngay (nhan bang cent, khong lech so le)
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
/** POST /api/transactions/hourly-wage: Ghi luong theo gio */
export const createHourlyWage = asyncHandler(async (req, res) => {
  const { walletId, categoryId, hourlyRate, numberOfHours, workDate, shift, description } = req.body;
  await assertCategoryMatches(req.user.id, categoryId, "income");
  // Tong tien = luong 1 gio x so gio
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
