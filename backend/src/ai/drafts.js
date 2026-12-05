/**
 * Ban nhap giao dich tu giong noi / chu go nhanh / anh hoa don.
 * Khong ghi gi vao so: tao the de nguoi dung bam Xac nhan (giong de xuat cua AI agent).
 */

import { Category, Wallet } from "../models/index.js";
import { badRequest, AppError } from "../utils/errors.js";
import { parseNaturalTransaction, scanReceiptOcrService, classifyByKeywords } from "../services/aiService.js";
import { matchCategoryRule } from "../services/categoryRuleService.js";
import { saveUploadedImage, detectImageMime, deleteFileByUrl } from "../services/fileService.js";
import { proposeTransactionDraft } from "./tools/actionTools.js";
import { serializeAction } from "./actions.js";

const normalize = (text) =>
  String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .trim();

/** Cau noi / go nhanh -> the xac nhan */
export const draftFromText = async (userId, text) => {
  const draft = await parseNaturalTransaction(userId, text);
  const out = await proposeTransactionDraft(
    { userId, sessionId: null },
    {
      type: draft.type,
      amount: draft.amount,
      walletId: draft.walletId,
      categoryId: draft.categoryId,
      description: draft.description,
      transactionDate: draft.transactionDate,
    },
    {
      source: "voice",
      warnings: draft.confidence < 0.7 ? ["Độ tin cậy thấp — hãy kiểm tra lại số tiền, ví và danh mục."] : [],
    }
  );
  return { action: serializeAction(out.__action), draft };
};

/** Anh hoa don -> luu anh + doc bang AI -> the xac nhan (kem anh) */
export const draftFromReceipt = async (userId, file, { walletId } = {}) => {
  const mimeType = detectImageMime(file?.buffer);
  if (!mimeType) throw badRequest("File không phải ảnh hợp lệ (JPEG, PNG, GIF, WebP)");
  const ocr = await scanReceiptOcrService(file.buffer, mimeType);
  if (!(ocr.amount > 0)) throw new AppError("Không đọc được số tiền trên hóa đơn. Hãy chụp rõ phần tổng tiền.", 422);

  const wallets = await Wallet.findAll({ where: { userId, isActive: true }, order: [["id", "ASC"]] });
  if (!wallets.length) throw badRequest("Bạn cần tạo ít nhất một ví trước");
  const wallet =
    (walletId && wallets.find((w) => w.id === Number(walletId))) ||
    wallets.find((w) => String(w.currency || "VND").toUpperCase() === ocr.currency) ||
    wallets[0];
  if (walletId && wallet.id !== Number(walletId)) throw badRequest("Ví không tồn tại hoặc đã tắt");

  const categories = await Category.findAll({ where: { userId, type: ocr.type }, attributes: ["id", "name", "type"], raw: true });
  const rule = await matchCategoryRule(userId, {
    description: ocr.merchant || ocr.description,
    note: `${ocr.description || ""} ${ocr.categoryName || ""}`,
    type: ocr.type,
    amount: ocr.amount,
    walletId: wallet.id,
  });
  const byRule = rule && categories.find((c) => c.id === rule.categoryId);
  const byName = categories.find((c) => normalize(c.name) === normalize(ocr.categoryName));
  const category = byRule || byName || classifyByKeywords(`${ocr.categoryName} ${ocr.description} ${ocr.merchant}`, categories);

  const { url: receiptUrl } = await saveUploadedImage(userId, "receipt", file);
  try {
    const warnings = [];
    if (String(wallet.currency || "VND").toUpperCase() !== ocr.currency) {
      warnings.push(`Hóa đơn tính bằng ${ocr.currency} nhưng ví "${wallet.name}" dùng ${wallet.currency || "VND"} — kiểm tra lại số tiền.`);
    }
    if (ocr.confidence < 0.6) warnings.push("Ảnh khó đọc — hãy kiểm tra lại số tiền và ngày.");
    const out = await proposeTransactionDraft(
      { userId, sessionId: null },
      {
        type: ocr.type,
        amount: ocr.amount,
        walletId: wallet.id,
        categoryId: category?.id ?? null,
        description: ocr.description || ocr.merchant || "Hóa đơn",
        transactionDate: ocr.transactionDate,
        note: [ocr.merchant, ocr.note].filter(Boolean).join(" · ").slice(0, 500) || null,
      },
      { receiptUrl, source: "receipt_ocr", warnings }
    );
    return { action: serializeAction(out.__action), draft: { ...ocr, walletId: wallet.id, categoryId: category?.id ?? null, receiptUrl } };
  } catch (err) {
    await deleteFileByUrl(userId, receiptUrl).catch(() => {});
    throw err;
  }
};

