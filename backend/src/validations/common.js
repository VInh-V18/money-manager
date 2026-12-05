/**
 * Kieu du lieu dung chung cho moi schema zod: so tien, boolean nhan ca chuoi, ngay YYYY-MM-DD,
 * va bien schema tao moi thanh schema cap nhat (moi truong tuy chon, khong ap mac dinh).
 */

import { z } from "zod";
import { MAX_AMOUNT } from "../utils/money.js";
import { isValidDateOnly } from "../utils/date.js";

/** So co toi da 2 chu so thap phan (cho phep sai so nhi phan rat nho) */
const hasAtMostTwoDecimals = (n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

/** So tien > 0, toi da MAX_AMOUNT, toi da 2 chu so thap phan */
export const money = (message = "Số tiền phải > 0") =>
  z.coerce
    .number()
    .positive(message)
    .max(MAX_AMOUNT, "Số tiền quá lớn")
    .refine(hasAtMostTwoDecimals, "Số tiền tối đa 2 chữ số thập phân");

/** So tien >= 0 */
export const moneyNonNegative = (message = "Số tiền không được âm") =>
  z.coerce
    .number()
    .min(0, message)
    .max(MAX_AMOUNT, "Số tiền quá lớn")
    .refine(hasAtMostTwoDecimals, "Số tiền tối đa 2 chữ số thập phân");

const TRUE_STRINGS = new Set(["true", "1", "on", "yes"]);
const FALSE_STRINGS = new Set(["false", "0", "off", "no", ""]);

/**
 * Boolean chap nhan ca chuoi (query string / form-data).
 * z.coerce.boolean() bien "false" thanh true (Boolean("false") === true) -> sai.
 */
export const boolish = () =>
  z.preprocess((value) => {
    if (typeof value === "string") {
      const v = value.trim().toLowerCase();
      if (TRUE_STRINGS.has(v)) return true;
      if (FALSE_STRINGS.has(v)) return false;
    }
    if (value === 1) return true;
    if (value === 0) return false;
    return value;
  }, z.boolean());

/** Bo lop .default() (ke ca long nhau) de truong cap nhat khong tu nhan gia tri mac dinh */
const stripDefault = (schema) => (schema instanceof z.ZodDefault ? stripDefault(schema.unwrap()) : schema);

/**
 * Schema cho request CAP NHAT: moi truong deu tuy chon va KHONG ap gia tri mac dinh.
 * (Zod v4: `.partial()` van ap .default() -> PUT {name} se ghi de cac truong khac
 * ve mac dinh, vd currentAmount cua muc tieu ve 0.)
 */
export const updateSchemaOf = (objectSchema) =>
  z.object(
    Object.fromEntries(
      Object.entries(objectSchema.shape).map(([key, field]) => [key, stripDefault(field).optional()])
    )
  );

/**
 * Ngay dang YYYY-MM-DD VA ton tai that (chan 2026-02-30, 2026-13-01...).
 * Regex don thuan cho lot ngay khong hop le xuong DB (MySQL luu thanh 0000-00-00 / loi).
 */
export const dateOnly = (message = "Ngày phải dạng YYYY-MM-DD hợp lệ") =>
  z.string().refine(isValidDateOnly, message);
