/** Route /api/imports: nhap sao ke ngan hang (.csv / .xlsx) - xem truoc roi moi ghi giao dich. */

import express from "express";
import * as ctrl from "../controllers/importController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { uploadStatement } from "../middlewares/uploadMiddleware.js";
import { statementCommitSchema, statementPreviewSchema } from "../validations/importValidation.js";

const router = express.Router();
router.use(protectedRoute);

// Doc sao ke ngan hang/vi dien tu, phan loai, danh dau trung
router.post("/statement/preview", uploadStatement.single("file"), validate(statementPreviewSchema), ctrl.preview);
// Nhap cac dong sao ke da chon
router.post("/statement/commit", validate(statementCommitSchema), ctrl.commit);

export default router;
