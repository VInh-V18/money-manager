/**
 * Nhan file upload (multer). Moi file giu trong bo nho (khong ghi dia), gioi han loai va kich thuoc:
 * - uploadImage: anh hoa don / avatar (JPEG, PNG, GIF, WebP)
 * - uploadJson: file sao luu JSON de khoi phuc
 * - uploadCsv: CSV giao dich
 * - uploadStatement: sao ke ngan hang .csv / .xlsx
 */

import multer from "multer";
import path from "path";
import fs from "fs";
import env from "../config/env.js";
import { badRequest } from "../utils/errors.js";

// Tao thu muc upload neu chua co (cac bo upload ben duoi deu doc trong bo nho)
const uploadDir = path.resolve(env.UPLOAD_DIR);
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Whitelist of allowed MIME types for images + canonical extension
const ALLOWED_IMAGE_TYPES = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
};

// Giu file trong bo nho -> services/fileService.js kiem tra chu ky anh roi luu vao DB
const imageStorage = multer.memoryStorage();

/** Tu choi ngay neu kieu MIME khong nam trong danh sach anh cho phep */
const imageFilter = (req, file, cb) => {
  if (!ALLOWED_IMAGE_TYPES[file.mimetype]) {
    return cb(badRequest("Chỉ cho phép upload ảnh (JPEG, PNG, GIF, WebP)"), false);
  }
  cb(null, true);
};

// Upload anh: 1 file / request, toi da MAX_FILE_SIZE
export const uploadImage = multer({
  storage: imageStorage,
  fileFilter: imageFilter,
  limits: {
    fileSize: env.MAX_FILE_SIZE,
    files: 1, // one file per request
  },
});

// Upload file sao luu JSON (toi da 2 MB)
export const uploadJson = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    const isJson = file.mimetype === "application/json" || /\.json$/i.test(file.originalname);
    if (!isJson) return cb(badRequest("Chỉ cho phép upload file JSON"), false);
    cb(null, true);
  },
  limits: { fileSize: Math.min(env.MAX_FILE_SIZE, 2 * 1024 * 1024), files: 1 },
});

// Upload CSV giao dich (toi da 5 MB)
export const uploadCsv = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    const isCsv =
      file.mimetype === "text/csv" ||
      file.mimetype === "application/csv" ||
      /\.csv$/i.test(file.originalname);
    if (!isCsv) return cb(badRequest("Chỉ cho phép upload file CSV"), false);
    cb(null, true);
  },
  limits: { fileSize: Math.min(env.MAX_FILE_SIZE, 5 * 1024 * 1024), files: 1 },
});

/** Sao ke ngan hang / vi: CSV hoac Excel .xlsx (doc trong bo nho, khong luu file) */
export const uploadStatement = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    const ok = /\.(csv|xlsx|xls)$/i.test(file.originalname) ||
      ["text/csv", "application/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"].includes(file.mimetype);
    if (!ok) return cb(badRequest("Chỉ hỗ trợ file sao kê .csv hoặc .xlsx"), false);
    cb(null, true);
  },
  limits: { fileSize: Math.min(env.MAX_FILE_SIZE, 5 * 1024 * 1024), files: 1 },
});
