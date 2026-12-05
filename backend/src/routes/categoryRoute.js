/** Route /api/categories: danh muc thu / chi (CRUD, danh muc cha - con). Can dang nhap. */

import express from "express";
import * as ctrl from "../controllers/categoryController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import {
  createCategorySchema,
  updateCategorySchema,
} from "../validations/categoryValidation.js";

const router = express.Router();
router.use(protectedRoute);

// Danh sach danh muc
router.get("/", ctrl.listCategories);
// Tao danh muc
router.post("/", validate(createCategorySchema), ctrl.createCategory);
// Chi tiet danh muc
router.get("/:id", ctrl.getCategory);
// Sua danh muc
router.put("/:id", validate(updateCategorySchema), ctrl.updateCategory);
// Xoa danh muc
router.delete("/:id", ctrl.deleteCategory);

export default router;
