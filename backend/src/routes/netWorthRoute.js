import express from "express";
import * as ctrl from "../controllers/netWorthController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { createNetWorthItemSchema, updateNetWorthItemSchema } from "../validations/netWorthValidation.js";

const router = express.Router();
router.use(protectedRoute);
router.get("/", ctrl.overview);
router.post("/items", validate(createNetWorthItemSchema), ctrl.createItem);
router.put("/items/:id", validate(updateNetWorthItemSchema), ctrl.updateItem);
router.delete("/items/:id", ctrl.deleteItem);

export default router;
