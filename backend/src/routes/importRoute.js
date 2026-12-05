import express from "express";
import * as ctrl from "../controllers/importController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";
import { uploadStatement } from "../middlewares/uploadMiddleware.js";
import { statementCommitSchema, statementPreviewSchema } from "../validations/importValidation.js";

const router = express.Router();
router.use(protectedRoute);

router.post("/statement/preview", uploadStatement.single("file"), validate(statementPreviewSchema), ctrl.preview);
router.post("/statement/commit", validate(statementCommitSchema), ctrl.commit);

export default router;
