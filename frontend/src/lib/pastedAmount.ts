/**
 * So dan vao (tu email ngan hang, bang tinh...) co the theo kieu My "1,234.56" hoac Viet
 * "1.234,56". Dau xuat hien SAU CUNG la dau thap phan neu co ca hai; chi co mot loai dau:
 * la thap phan khi chi xuat hien 1 lan va theo sau boi 1-2 chu so (khi cho phep so le).
 * Tra ve dang chuan "nguyen,le" cho phan xu ly ben duoi.
 */
export const normalizePastedAmount = (raw: string, decimals: number) => {
  const text = raw.replace(/[^\d.,]/g, "");
  const lastDot = text.lastIndexOf(".");
  const lastComma = text.lastIndexOf(",");
  let decimalAt = -1;
  if (lastDot !== -1 && lastComma !== -1) {
    decimalAt = Math.max(lastDot, lastComma);
  } else if (decimals > 0) {
    const sep = lastDot !== -1 ? "." : lastComma !== -1 ? "," : null;
    if (sep && text.split(sep).length === 2 && /^\d{1,2}$/.test(text.slice(text.lastIndexOf(sep) + 1))) {
      decimalAt = text.lastIndexOf(sep);
    }
  }
  if (decimalAt === -1) return text.replace(/\D/g, "");
  const intDigits = text.slice(0, decimalAt).replace(/\D/g, "");
  const fracDigits = text.slice(decimalAt + 1).replace(/\D/g, "");
  return decimals > 0 ? `${intDigits},${fracDigits}` : intDigits;
};
