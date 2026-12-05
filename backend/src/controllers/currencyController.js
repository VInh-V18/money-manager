/**
 * Xu ly request /api/currencies (tien te, ty gia, doi tien te chinh) va cac thao tac ty gia cua admin.
 * Logic quy doi nam o services/currencyService.js.
 */

import { asyncHandler } from "../utils/asyncHandler.js";
import { ok } from "../utils/response.js";
import { badRequest } from "../utils/errors.js";
import {
  SUPPORTED_CURRENCIES,
  changeBaseCurrency,
  fetchLatestRates,
  getRateTable,
  getUserBaseCurrency,
  rateBetween,
  saveRates,
  backfillBaseAmounts,
} from "../services/currencyService.js";
import { writeActivityLog } from "../services/activityLogService.js";
import { emitDataChanged } from "../utils/socket.js";

/**
 * GET /api/currencies: Tien te ho tro + ty gia
 * Danh sach tien te + ty gia quy doi ve tien te chinh cua user (1 don vi = ? base)
 */
export const listCurrencies = asyncHandler(async (req, res) => {
  const [baseCurrency, { rates, asOf }] = await Promise.all([getUserBaseCurrency(req.user.id), getRateTable()]);
  // Kem ty gia: 1 don vi tien nay = bao nhieu tien te chinh
  const items = SUPPORTED_CURRENCIES.map((c) => ({ ...c, rateToBase: rateBetween(rates, c.code, baseCurrency) }));
  return ok(res, { baseCurrency, ratesAsOf: asOf, items });
});

/**
 * PUT /api/currencies/base: Doi tien te chinh
 * Doi tien te chinh -> quy doi lai toan bo giao dich (ty gia tai ngay giao dich)
 */
export const updateBaseCurrency = asyncHandler(async (req, res) => {
  const previous = await getUserBaseCurrency(req.user.id);
  const result = await changeBaseCurrency(req.user.id, req.body.baseCurrency);
  await writeActivityLog({
    userId: req.user.id,
    action: "CHANGE_BASE_CURRENCY",
    entityType: "user",
    entityId: req.user.id,
    payload: { from: previous, to: result.baseCurrency, converted: result.converted, missing: result.missing },
    ipAddress: req.ip,
  });
  emitDataChanged(req.user.id, { entity: "wallet", action: "base-currency" });
  return ok(
    res,
    result,
    result.missing
      ? `Đã đổi sang ${result.baseCurrency}; ${result.missing} giao dịch chưa có tỷ giá để quy đổi`
      : `Đã đổi tiền tệ chính sang ${result.baseCurrency}`
  );
});

// ===== Admin =====
/** POST /api/admin/fx/refresh: Cap nhat ty gia ngay */
export const refreshRates = asyncHandler(async (req, res) => {
  const result = await fetchLatestRates();
  // Co ty gia moi -> quy doi not cac giao dich ngoai te con thieu baseAmount
  const converted = await backfillBaseAmounts();
  return ok(res, { ...result, converted }, `Đã cập nhật ${result.saved} tỷ giá`);
});

/**
 * PUT /api/admin/fx/rates: Dat ty gia thu cong
 * Nhap tay ty gia (khi API loi): rates tinh theo 1 USD
 */
export const setManualRates = asyncHandler(async (req, res) => {
  const { rates, date } = req.body;
  const saved = await saveRates(rates, { date, source: "manual" });
  if (!saved) throw badRequest("Không có tỷ giá hợp lệ nào được lưu");
  const converted = await backfillBaseAmounts();
  await writeActivityLog({
    userId: req.user.id,
    action: "SET_FX_RATES",
    entityType: "exchange_rate",
    entityId: null,
    payload: { rates, date },
    ipAddress: req.ip,
  });
  return ok(res, { saved, converted }, `Đã lưu ${saved} tỷ giá`);
});
