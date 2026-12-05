import { asyncHandler } from "../utils/asyncHandler.js";
import { ok } from "../utils/response.js";
import * as account from "../services/accountService.js";
import { writeActivityLog } from "../services/activityLogService.js";

/** ZIP toan bo du lieu (khong luu tren may chu, tao moi moi lan tai) */
export const exportData = asyncHandler(async (req, res) => {
  const { buffer, filename } = await account.buildDataExportZip(req.user);
  await writeActivityLog({ userId: req.user.id, action: "data_export", entityType: "user", entityId: req.user.id, payload: { bytes: buffer.length }, ipAddress: req.ip });
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-store");
  return res.send(buffer);
});

export const deletionStatus = asyncHandler(async (req, res) => ok(res, account.deletionStatus(req.user)));

export const scheduleDeletion = asyncHandler(async (req, res) =>
  ok(
    res,
    await account.scheduleDeletion(req.user, { ...req.body, sessionId: req.auth?.sid ?? null, ipAddress: req.ip }),
    `Tài khoản sẽ bị xoá sau ${account.DELETION_GRACE_DAYS} ngày — huỷ được trước thời điểm đó`
  )
);

export const cancelDeletion = asyncHandler(async (req, res) => ok(res, await account.cancelDeletion(req.user, { ipAddress: req.ip }), "Đã huỷ xoá tài khoản"));
