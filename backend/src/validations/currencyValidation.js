import { z } from "zod";
import { dateOnly } from "./common.js";
import { SUPPORTED_CODES } from "../services/currencyService.js";

export const currencyCode = (message = "Loại tiền không được hỗ trợ") =>
  z
    .string()
    .trim()
    .toUpperCase()
    .refine((code) => SUPPORTED_CODES.has(code), message);

export const baseCurrencySchema = z.object({ baseCurrency: currencyCode() });

export const manualRatesSchema = z.object({
  rates: z.record(z.string().trim().toUpperCase(), z.coerce.number().positive().max(1e9)),
  date: dateOnly().optional(),
});
