import * as React from "react";
import { Input } from "@/components/ui/input";

interface Props extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> {
  value: number | string | undefined | null;
  onChange: (value: number) => void;
  /** So chu so thap phan cho phep (VND = 0; USD/EUR... = 2) */
  decimals?: number;
  /** Cho phep so am (doi soat the tin dung, vi no) */
  allowNegative?: boolean;
}

const MAX_INTEGER_DIGITS = 12; // backend gioi han ~1 nghin ty -> khong vuot Number an toan

const groupThousands = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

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

/** Hien thi so tu value (khi value doi tu ben ngoai, vd mo form sua) */
const formatValue = (value: Props["value"], decimals: number) => {
  if (value === undefined || value === null || value === "") return "";
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  const negative = n < 0;
  const abs = Math.abs(n);
  if (decimals === 0) return (negative ? "-" : "") + groupThousands(String(Math.round(abs)));
  const [int, frac = ""] = abs.toFixed(decimals).split(".");
  const trimmed = frac.replace(/0+$/, "");
  return (negative ? "-" : "") + groupThousands(int) + (trimmed ? `,${trimmed}` : "");
};

/**
 * O nhap so tien kieu Viet Nam: "1.500.000" (dau cham ngan cach hang nghin),
 * phan thap phan dung dau phay ("12,5") - go "." cung duoc hieu la dau thap phan
 * khi cho phep so le. onChange tra ve so (number).
 */
export function CurrencyInput({ value, onChange, decimals = 0, allowNegative = false, ...props }: Props) {
  const [text, setText] = React.useState(() => formatValue(value, decimals));
  const lastEmitted = React.useRef<number | null>(value === undefined || value === null || value === "" ? null : Number(value));

  // dong bo khi gia tri doi tu ben ngoai (reset form, chon mau...)
  React.useEffect(() => {
    const incoming = value === undefined || value === null || value === "" ? null : Number(value);
    if (incoming !== lastEmitted.current) {
      lastEmitted.current = incoming;
      setText(formatValue(value, decimals));
    }
  }, [value, decimals]);

  const handleChange = (raw: string) => {
    const negative = allowNegative && raw.trim().startsWith("-");
    let body = raw;
    // dan / tu dien ca so (thay doi nhieu ky tu mot luc) -> doan dinh dang so dan vao
    const pasted = raw.length - text.length > 1 || (text === "" && raw.length > 1);
    if (pasted) {
      body = normalizePastedAmount(raw, decimals);
    } else if (decimals > 0) {
      // Dau "." do nguoi dung vua go (khong phai dau nhom hang nghin do o tu chen)
      // -> hieu la dau thap phan; dan "12.50" vao o trong cung vay.
      let at = 0;
      while (at < text.length && raw[at] === text[at]) at++;
      const typedDot = raw.length === text.length + 1 && raw[at] === ".";
      const pastedDecimal = text === "" && /^-?[\d]+\.\d{1,2}$/.test(raw.trim());
      if ((typedDot || pastedDecimal) && !raw.includes(",")) {
        const dotAt = typedDot ? at : raw.lastIndexOf(".");
        body = raw.slice(0, dotAt) + "," + raw.slice(dotAt + 1);
      }
    }
    body = body.replace(/[^\d,]/g, "");
    let intPart = body;
    let fracPart: string | null = null;
    if (decimals > 0) {
      const sepAt = body.indexOf(",");
      if (sepAt !== -1) {
        intPart = body.slice(0, sepAt);
        fracPart = body.slice(sepAt + 1).replace(/\D/g, "").slice(0, decimals);
      }
    }
    intPart = intPart.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, MAX_INTEGER_DIGITS);
    body = groupThousands(intPart) + (fracPart !== null ? `,${fracPart}` : "");

    const display = (negative ? "-" : "") + body;
    setText(display);

    const numeric = intPart === "" && !fracPart ? 0 : Number(`${intPart || "0"}.${fracPart || "0"}`);
    const result = negative ? -numeric : numeric;
    lastEmitted.current = result;
    onChange(result);
  };

  return (
    <Input
      type="text"
      inputMode={decimals > 0 ? "decimal" : "numeric"}
      value={text}
      onChange={(e) => handleChange(e.target.value)}
      {...props}
    />
  );
}
