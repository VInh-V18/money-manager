/**
 * Xu ly request /api/imports: nhap sao ke ngan hang. Buoc 1 preview: doc file, doan danh muc, danh dau dong trung;
 * buoc 2 commit: ghi cac dong nguoi dung chon. Logic doc file nam o services/statementImportService.js.
 */

import { asyncHandler } from "../utils/asyncHandler.js";
import { ok } from "../utils/response.js";
import { badRequest } from "../utils/errors.js";
import { previewStatement, commitStatement } from "../services/statementImportService.js";
import { writeActivityLog } from "../services/activityLogService.js";
import { emitDataChanged } from "../utils/socket.js";
import { assertOwnedRefs } from "../services/ownershipService.js";

/** POST /api/imports/statement/preview: doc file sao ke (CSV / Excel) va tra ve cac dong de nguoi dung xem lai */
/** POST /api/imports/statement/preview: Doc sao ke ngan hang/vi dien tu, phan loai, danh dau trung */
export const preview = asyncHandler(async (req, res) => {
  if (!req.file) throw badRequest("Chưa chọn file sao kê");
  const result = await previewStatement(req.user.id, {
    buffer: req.file.buffer,
    filename: req.file.originalname,
    walletId: req.body.walletId,
    useAi: req.body.useAi,
  });
  return ok(res, result, `Đọc được ${result.stats.total} giao dịch (${result.stats.duplicates} có vẻ đã nhập)`);
});

/** POST /api/imports/statement/commit: ghi cac dong da chon thanh giao dich */
/** POST /api/imports/statement/commit: Nhap cac dong sao ke da chon */
export const commit = asyncHandler(async (req, res) => {
  // danh muc phai thuoc user (kiem tra 1 lan cho moi id khac nhau)
  const categoryIds = [...new Set(req.body.rows.map((r) => r.categoryId).filter(Boolean))];
  for (const categoryId of categoryIds) await assertOwnedRefs(req.user.id, { categoryId });
  const result = await commitStatement(req.user.id, req.body);
  await writeActivityLog({
    userId: req.user.id,
    action: "IMPORT_STATEMENT",
    entityType: "wallet",
    entityId: req.body.walletId,
    payload: { bank: req.body.bank || null, imported: result.imported, skipped: result.skipped, failed: result.failed },
    ipAddress: req.ip,
  });
  if (result.imported) emitDataChanged(req.user.id, { entity: "transaction", action: "import", walletIds: [req.body.walletId] });
  return ok(
    res,
    result,
    `Đã nhập ${result.imported} giao dịch` +
      (result.skipped ? `, bỏ qua ${result.skipped} đã nhập trước đó` : "") +
      (result.failed ? `, ${result.failed} lỗi` : "")
  );
});
