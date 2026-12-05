/** Route /api/currencies: danh sach tien te ho tro, ty gia hien tai, doi tien te chinh cua nguoi dung. */

import express from "express";
import * as ctrl from "../controllers/currencyController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { baseCurrencySchema } from "../validations/currencyValidation.js";

const router = express.Router();
router.use(protectedRoute);

// Tien te ho tro + ty gia
router.get("/", ctrl.listCurrencies);
// Doi tien te chinh
router.put("/base", validate(baseCurrencySchema), ctrl.updateBaseCurrency);

export default router;
