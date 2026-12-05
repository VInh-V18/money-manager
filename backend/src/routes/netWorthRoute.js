/** Route /api/net-worth: tai san rong (vi + tai san ngoai vi - khoan vay), lich su theo thang. */

import express from "express";
import * as ctrl from "../controllers/netWorthController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { createNetWorthItemSchema, updateNetWorthItemSchema } from "../validations/netWorthValidation.js";

const router = express.Router();
router.use(protectedRoute);
// Tai san rong hien tai (vi + tai san + phai thu − khoan vay − no) + lich su 24 thang
router.get("/", ctrl.overview);
// Them tai san / khoan vay ngoai vi (nha, xe, vang, co phieu, vay mua nha...)
router.post("/items", validate(createNetWorthItemSchema), ctrl.createItem);
// Cap nhat gia tri / thong tin
router.put("/items/:id", validate(updateNetWorthItemSchema), ctrl.updateItem);
// Xoa tai san / khoan vay
router.delete("/items/:id", ctrl.deleteItem);

export default router;
