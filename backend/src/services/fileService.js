/**
 * File nguoi dung tai len (anh dai dien, anh hoa don) luu ngay trong DB (bang stored_files), phuc vu qua
 * /api/files/<uuid> va chi chu so huu doc duoc. Kiem tra dung la anh bang chu ky nhi phan, khong tin duoi file.
 */

import crypto from "crypto";
import fs from "fs/promises";
import path from "path";

import env from "../config/env.js";
import { StoredFile, Transaction, User, sequelize } from "../models/index.js";
import { badRequest, notFoundError } from "../utils/errors.js";

export const FILE_URL_PREFIX = "/api/files/";  // duong dan file moi (luu trong DB)
const LEGACY_PREFIX = "/uploads/";  // duong dan file cu luu tren dia (truoc khi chuyen vao DB)

/** Nhan dien anh qua chu ky nhi phan (khong tin Content-Type do client gui) */
const SIGNATURES = [
  { mime: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/gif", test: (b) => b.subarray(0, 6).toString("ascii") === "GIF87a" || b.subarray(0, 6).toString("ascii") === "GIF89a" },
  { mime: "image/webp", test: (b) => b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP" },
];

/** Loai anh that su cua file (JPEG / PNG / GIF / WebP) hoac null neu khong phai anh */
export const detectImageMime = (buffer) =>
  buffer && buffer.length >= 12 ? SIGNATURES.find((s) => s.test(buffer))?.mime ?? null : null;

/** Luu anh vao DB voi id UUID ngau nhien (khong doan duoc), tra ve URL /api/files/<id> */
export const saveUploadedImage = async (userId, kind, file) => {
  if (!file?.buffer?.length) throw badRequest("Không có file upload");
  const mimeType = detectImageMime(file.buffer);
  if (!mimeType) throw badRequest("File không phải ảnh hợp lệ (JPEG, PNG, GIF, WebP)");
  const row = await StoredFile.create({
    id: crypto.randomUUID(),
    userId,
    kind,
    mimeType,
    size: file.buffer.length,
    data: file.buffer,
  });
  return { id: row.id, url: `${FILE_URL_PREFIX}${row.id}`, mimeType };
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Lay id file tu URL /api/files/<uuid>; URL la -> null */
export const fileIdFromUrl = (url) => {
  if (typeof url !== "string" || !url.startsWith(FILE_URL_PREFIX)) return null;
  const id = url.slice(FILE_URL_PREFIX.length);
  return UUID_RE.test(id) ? id : null;
};

/** URL anh hoa don hop le: file cua chinh user (hoac duong dan cu /uploads/...) */
export const assertOwnReceiptUrl = async (userId, url) => {
  if (url === null || url === undefined || url === "") return;
  if (typeof url === "string" && url.startsWith(LEGACY_PREFIX) && /^\/uploads\/[\w.-]+$/.test(url)) return;
  const id = fileIdFromUrl(url);
  if (!id) throw badRequest("Ảnh hóa đơn không hợp lệ");
  const exists = await StoredFile.count({ where: { id, userId, kind: "receipt" } });
  if (!exists) throw badRequest("Ảnh hóa đơn không tồn tại");
};

/** Doc file (chi chu so huu) */
export const readOwnFile = async (userId, id) => {
  if (!UUID_RE.test(String(id))) throw notFoundError("Không tìm thấy file");
  const row = await StoredFile.scope("withData").findOne({ where: { id, userId } });
  if (!row) throw notFoundError("Không tìm thấy file");
  return row;
};

/** File cu luu tren dia (/uploads/<ten>) - chi tra cho dung chu so huu */
export const readLegacyFile = async (userId, filename) => {
  if (!/^[\w.-]+$/.test(String(filename)) || filename.includes("..")) throw notFoundError("Không tìm thấy file");
  const url = `${LEGACY_PREFIX}${filename}`;
  const [isAvatar, isReceipt] = await Promise.all([
    User.count({ where: { id: userId, avatarUrl: url } }),
    Transaction.count({ where: { userId, receiptUrl: url }, paranoid: false }),
  ]);
  if (!isAvatar && !isReceipt) throw notFoundError("Không tìm thấy file");
  const fullPath = path.join(path.resolve(env.UPLOAD_DIR), filename);
  const buffer = await fs.readFile(fullPath).catch(() => null);
  if (!buffer) throw notFoundError("File không còn trên máy chủ");
  return { data: buffer, mimeType: detectImageMime(buffer) || "application/octet-stream" };
};

/** Xoa file theo URL (chi file cua chinh nguoi dung; URL cu / la thi bo qua) */
export const deleteFileByUrl = async (userId, url) => {
  const id = fileIdFromUrl(url);
  if (id) await StoredFile.destroy({ where: { id, userId } });
};

/** Xoa anh hoa don tai len nhung khong gan vao giao dich nao sau `olderThanHours` gio */
export const cleanupOrphanReceipts = async (olderThanHours = 24) => {
  const cutoff = new Date(Date.now() - olderThanHours * 3600 * 1000);
  const [result] = await sequelize.query(
    `DELETE f FROM stored_files f
     WHERE f.kind = 'receipt' AND f.createdAt < :cutoff
       AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.receiptUrl = CONCAT(:prefix, f.id))`,
    { replacements: { cutoff, prefix: FILE_URL_PREFIX } }
  );
  return result?.affectedRows ?? 0;
};

