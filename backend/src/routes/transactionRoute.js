/**
 * Route /api/transactions: giao dich thu / chi - danh sach (loc, phan trang), tao / sua / xoa, thung rac,
 * thu nhap theo ngay / gio, anh hoa don, xuat CSV. Can dang nhap.
 */

import express from "express";
import * as ctrl from "../controllers/transactionController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { uploadImage } from "../middlewares/uploadMiddleware.js";
import {
  createTransactionSchema,
  deleteTransactionsBulkSchema,
  updateTransactionSchema,
  listTransactionQuerySchema,
  createDailyWageSchema,
  createHourlyWageSchema,
} from "../validations/transactionValidation.js";

const router = express.Router();
router.use(protectedRoute);

// route co tham so cu the dat truoc /:id
// Giao dich gan day
router.get("/recent", ctrl.getRecentTransactions);
// Tim giao dich
router.get("/search", ctrl.searchTransactions);
// Thung rac giao dich
router.get("/trash", ctrl.listDeletedTransactions);

// Danh sach giao dich (loc, phan trang)
router.get("/", validate(listTransactionQuerySchema, "query"), ctrl.listTransactions);
// Tao giao dich (Idempotency-Key chong tao trung)
router.post("/", validate(createTransactionSchema), ctrl.createTransaction);
// Tai anh hoa don
router.post("/receipt", uploadImage.single("receipt"), ctrl.uploadTransactionReceipt);
// Doc hoa don bang AI
router.post("/receipt/ocr", uploadImage.single("receipt"), ctrl.scanReceiptOcr);
// Xoa nhieu giao dich
router.delete("/bulk", validate(deleteTransactionsBulkSchema), ctrl.deleteTransactionsBulk);

// helper api thu nhap theo ngay/gio
// Ghi luong theo ngay
router.post(
  "/daily-wage",
  validate(createDailyWageSchema),
  ctrl.createDailyWage
);
// Ghi luong theo gio
router.post(
  "/hourly-wage",
  validate(createHourlyWageSchema),
  ctrl.createHourlyWage
);

// Chi tiet giao dich
router.get("/:id", ctrl.getTransaction);
// Khoi phuc giao dich tu thung rac
router.post("/:id/restore", ctrl.restoreTransaction);
// Sua giao dich
router.put("/:id", validate(updateTransactionSchema), ctrl.updateTransaction);
// Xoa giao dich (vao thung rac)
router.delete("/:id", ctrl.deleteTransaction);

export default router;
