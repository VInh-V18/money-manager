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

router.get("/", validate(listCategoryRulesQuerySchema, "query"), ctrl.list);
router.post("/", validate(createCategoryRuleSchema), ctrl.create);
router.post("/test", validate(testCategoryRuleSchema), ctrl.test);
router.post("/apply", validate(applyCategoryRulesSchema), ctrl.apply);
router.delete("/learned", ctrl.clearLearned);
router.put("/:id", validate(updateCategoryRuleSchema), ctrl.update);
router.delete("/:id", ctrl.remove);

export default router;
