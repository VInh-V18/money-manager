/** Route /api/category-rules: quy tac tu phan loai giao dich (tao / sua / thu / ap dung lai cho giao dich cu). */

import express from "express";
import * as ctrl from "../controllers/categoryRuleController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import {
  applyCategoryRulesSchema,
  createCategoryRuleSchema,
  listCategoryRulesQuerySchema,
  testCategoryRuleSchema,
  updateCategoryRuleSchema,
} from "../validations/categoryRuleValidation.js";

const router = express.Router();
router.use(protectedRoute);

// Danh sach quy tac tu phan loai (tu dat + tu hoc)
router.get("/", validate(listCategoryRulesQuerySchema, "query"), ctrl.list);
// Them quy tac: mo ta chua/bat dau/dung bang tu khoa -> danh muc
router.post("/", validate(createCategoryRuleSchema), ctrl.create);
// Thu mot mo ta: quy tac nao khop, ra danh muc nao
router.post("/test", validate(testCategoryRuleSchema), ctrl.test);
// Ap dung quy tac cho giao dich chua co danh muc (co che do xem truoc)
router.post("/apply", validate(applyCategoryRulesSchema), ctrl.apply);
// Xoa moi quy tac tu hoc
router.delete("/learned", ctrl.clearLearned);
// Sua quy tac (sua quy tac tu hoc -> thanh quy tac cua toi)
router.put("/:id", validate(updateCategoryRuleSchema), ctrl.update);
// Xoa quy tac
router.delete("/:id", ctrl.remove);

export default router;
