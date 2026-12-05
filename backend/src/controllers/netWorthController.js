/**
 * Xu ly request /api/net-worth: tai san rong = so du vi + tai san ngoai vi + khoan cho vay - khoan vay - no phai tra.
 * Logic nam o services/netWorthService.js.
 */

import { asyncHandler } from "../utils/asyncHandler.js";
import { created, ok } from "../utils/response.js";
import * as nw from "../services/netWorthService.js";

/** GET /api/net-worth: Tai san rong hien tai (vi + tai san + phai thu − khoan vay − no) + lich su 24 thang */
export const overview = asyncHandler(async (req, res) => ok(res, await nw.getNetWorthOverview(req.user.id)));
/** POST /api/net-worth/items: Them tai san / khoan vay ngoai vi (nha, xe, vang, co phieu, vay mua nha...) */
export const createItem = asyncHandler(async (req, res) => created(res, { item: await nw.createItem(req.user.id, req.body) }, "Đã thêm"));
/** PUT /api/net-worth/items/:id: Cap nhat gia tri / thong tin */
export const updateItem = asyncHandler(async (req, res) => ok(res, { item: await nw.updateItem(req.user.id, Number(req.params.id), req.body) }, "Đã cập nhật"));
/** DELETE /api/net-worth/items/:id: Xoa tai san / khoan vay */
export const deleteItem = asyncHandler(async (req, res) => ok(res, await nw.deleteItem(req.user.id, Number(req.params.id)), "Đã xoá"));
