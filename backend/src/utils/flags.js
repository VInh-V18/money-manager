/**
 * Doc cot BOOLEAN tu ket qua `raw: true` / query thuan: MySQL tra 0/1 chu khong phai true/false,
 * nen so sanh `=== false` se sai. Luon di qua ham nay khi doc co tu row tho.
 * @param {unknown} value
 * @param {boolean} [fallback] gia tri khi cot null/undefined (vd isActive mac dinh true)
 */
export const toBool = (value, fallback = false) => {
  if (value === null || value === undefined) return fallback;
  return value === true || value === 1 || value === "1" || value === "true";
};
