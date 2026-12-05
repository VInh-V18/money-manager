/**
 * Schema zod cho API tien te va ty gia: kiem tra va ep kieu du lieu dau vao.
 * Gan vao route bang validate(schema) (middlewares/validateMiddleware.js); cung la nguon sinh tai lieu OpenAPI.
 */

import { z } from "zod";
import { dateOnly } from "./common.js";
import { SUPPORTED_CODES } from "../services/currencyService.js";

export const currencyCode = (message = "Loại tiền không được hỗ trợ") =>
  z
    .string()
    .trim()
    .toUpperCase()
    .refine((code) => SUPPORTED_CODES.has(code), message);

export const baseCurrencySchema = z.object({ baseCurrency: currencyCode() });  // PUT /api/currencies/base

export const manualRatesSchema = z.object({  // PUT /api/admin/fx/rates
  rates: z.record(z.string().trim().toUpperCase(), z.coerce.number().positive().max(1e9)),
  date: dateOnly().optional(),
});
