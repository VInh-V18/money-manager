import { asyncHandler } from "../utils/asyncHandler.js";
import { ok } from "../utils/response.js";
import { badRequest } from "../utils/errors.js";
import { previewStatement, commitStatement } from "../services/statementImportService.js";
import { writeActivityLog } from "../services/activityLogService.js";
import { emitDataChanged } from "../utils/socket.js";
import { assertOwnedRefs } from "../services/ownershipService.js";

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
