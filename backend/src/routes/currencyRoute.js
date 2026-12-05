import express from "express";
import * as ctrl from "../controllers/currencyController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { baseCurrencySchema } from "../validations/currencyValidation.js";

const router = express.Router();
router.use(protectedRoute);

router.get("/", ctrl.listCurrencies);
router.put("/base", validate(baseCurrencySchema), ctrl.updateBaseCurrency);

export default router;
