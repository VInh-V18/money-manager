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
bankAccountRouter.get("/", ctrl.listAccounts);
bankAccountRouter.get("/banks", ctrl.banks);
bankAccountRouter.post("/", validate(createBankAccountSchema), ctrl.createAccount);
bankAccountRouter.post("/qr", validate(receiveQrSchema), ctrl.receiveQr);
bankAccountRouter.put("/:id", validate(updateBankAccountSchema), ctrl.updateAccount);
bankAccountRouter.delete("/:id", ctrl.deleteAccount);

export const billSplitRouter = express.Router();
billSplitRouter.use(protectedRoute);
billSplitRouter.get("/", validate(listBillSplitsQuerySchema, "query"), ctrl.listSplits);
billSplitRouter.post("/", validate(createBillSplitSchema), ctrl.createSplit);
billSplitRouter.get("/:id", ctrl.getSplit);
billSplitRouter.delete("/:id", ctrl.deleteSplit);
