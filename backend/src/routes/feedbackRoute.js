/** Route /api/feedback: nguoi dung gui va xem gop y / bao loi cua minh. */

import express from "express";
import * as ctrl from "../controllers/feedbackController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import {
  createFeedbackSchema,
  listFeedbackQuerySchema,
} from "../validations/feedbackValidation.js";

const router = express.Router();
router.use(protectedRoute);

// Gop y cua toi
router.get("/", validate(listFeedbackQuerySchema, "query"), ctrl.listFeedback);
// Gui gop y
router.post("/", validate(createFeedbackSchema), ctrl.createFeedback);

export default router;
