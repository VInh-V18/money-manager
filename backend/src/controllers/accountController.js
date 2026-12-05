/**
 * Xu ly request /api/account: tai toan bo du lieu ca nhan (ZIP) va hen xoa / huy xoa tai khoan.
 * Logic nam o services/accountService.js.
 */

import { asyncHandler } from "../utils/asyncHandler.js";
import { ok } from "../utils/response.js";
import * as account from "../services/accountService.js";
import { writeActivityLog } from "../services/activityLogService.js";

/**
 * GET /api/account/export: Tai toan bo du lieu cua toi (ZIP: backup JSON, CSV, anh hoa don)
 * ZIP toan bo du lieu (khong luu tren may chu, tao moi moi lan tai)
 */
export const exportData = asyncHandler(async (req, res) => {
  const { buffer, filename } = await account.buildDataExportZip(req.user);
  await writeActivityLog({ userId: req.user.id, action: "data_export", entityType: "user", entityId: req.user.id, payload: { bytes: buffer.length }, ipAddress: req.ip });
  // Tra file ZIP de trinh duyet tai ve; no-store: khong cache du lieu ca nhan
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-store");
  return res.send(buffer);
});

/** GET /api/account/deletion: Trang thai yeu cau xoa tai khoan */
export const deletionStatus = asyncHandler(async (req, res) => ok(res, account.deletionStatus(req.user)));

/** POST /api/account/deletion: Yeu cau xoa tai khoan (mat khau hoac vua dang nhap lai) — xoa vinh vien sau 7 ngay */
export const scheduleDeletion = asyncHandler(async (req, res) =>
  ok(
    res,
    await account.scheduleDeletion(req.user, { ...req.body, sessionId: req.auth?.sid ?? null, ipAddress: req.ip }),
    `Tài khoản sẽ bị xoá sau ${account.DELETION_GRACE_DAYS} ngày — huỷ được trước thời điểm đó`
  )
);

/** DELETE /api/account/deletion: Huy yeu cau xoa tai khoan */
export const cancelDeletion = asyncHandler(async (req, res) => ok(res, await account.cancelDeletion(req.user, { ipAddress: req.ip }), "Đã huỷ xoá tài khoản"));
