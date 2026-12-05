/** Route VietQR: /api/bank-accounts (tai khoan nhan tien, tao ma QR) va /api/bill-splits (chia tien nhom). */

import express from "express";
import * as ctrl from "../controllers/vietQrController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import {
  createBankAccountSchema,
  createBillSplitSchema,
  listBillSplitsQuerySchema,
  receiveQrSchema,
  updateBankAccountSchema,
} from "../validations/vietQrValidation.js";

export const bankAccountRouter = express.Router();
bankAccountRouter.use(protectedRoute);
// Tai khoan nhan tien (tao ma VietQR)
bankAccountRouter.get("/", ctrl.listAccounts);
// Danh sach ngan hang ho tro VietQR (ma BIN)
bankAccountRouter.get("/banks", ctrl.banks);
// Them tai khoan nhan tien
bankAccountRouter.post("/", validate(createBankAccountSchema), ctrl.createAccount);
// Tao ma VietQR nhan tien (so tien + noi dung tuy chon)
bankAccountRouter.post("/qr", validate(receiveQrSchema), ctrl.receiveQr);
// Sua ten chu tai khoan / dat lam mac dinh
bankAccountRouter.put("/:id", validate(updateBankAccountSchema), ctrl.updateAccount);
// Xoa tai khoan nhan tien
bankAccountRouter.delete("/:id", ctrl.deleteAccount);

export const billSplitRouter = express.Router();
billSplitRouter.use(protectedRoute);
// Cac lan chia tien nhom + tien do thu
billSplitRouter.get("/", validate(listBillSplitsQuerySchema, "query"), ctrl.listSplits);
// Chia hoa don: 1 giao dich chi tong + khoan no cho tung nguoi
billSplitRouter.post("/", validate(createBillSplitSchema), ctrl.createSplit);
// Chi tiet lan chia tien
billSplitRouter.get("/:id", ctrl.getSplit);
// Xoa lan chia tien (khi chua ai tra)
billSplitRouter.delete("/:id", ctrl.deleteSplit);
