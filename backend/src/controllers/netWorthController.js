import { asyncHandler } from "../utils/asyncHandler.js";
import { created, ok } from "../utils/response.js";
import * as nw from "../services/netWorthService.js";

export const overview = asyncHandler(async (req, res) => ok(res, await nw.getNetWorthOverview(req.user.id)));
export const createItem = asyncHandler(async (req, res) => created(res, { item: await nw.createItem(req.user.id, req.body) }, "Đã thêm"));
export const updateItem = asyncHandler(async (req, res) => ok(res, { item: await nw.updateItem(req.user.id, Number(req.params.id), req.body) }, "Đã cập nhật"));
export const deleteItem = asyncHandler(async (req, res) => ok(res, await nw.deleteItem(req.user.id, Number(req.params.id)), "Đã xoá"));
