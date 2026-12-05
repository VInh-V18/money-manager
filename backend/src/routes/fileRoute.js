/** Route /api/files: tai file nguoi dung (anh dai dien, anh hoa don) - chi chu so huu xem duoc, can dang nhap. */

import express from "express";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { readOwnFile, readLegacyFile } from "../services/fileService.js";

const router = express.Router();
router.use(protectedRoute);

const send = (res, { data, mimeType }) => {
  res.setHeader("Content-Type", mimeType);
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", "inline");
  res.send(Buffer.from(data));
};

// file cu tren dia (truoc khi chuyen sang luu DB)
// Tai file dinh kem kieu cu
router.get("/legacy/:name", asyncHandler(async (req, res) => send(res, await readLegacyFile(req.user.id, req.params.name))));
// Tai file dinh kem (chi chu so huu)
router.get("/:id", asyncHandler(async (req, res) => send(res, await readOwnFile(req.user.id, req.params.id))));

export default router;
