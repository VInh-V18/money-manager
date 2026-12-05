/** O nhap so tien dung chung cho moi form co so tien (giao dich, vi, ngan sach, no, muc tieu...). */

import * as React from "react";
import { Input } from "@/components/ui/input";
import { normalizePastedAmount } from "@/lib/pastedAmount";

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
  // Gia tri vua bao ra ngoai qua onChange: de phan biet value doi do chinh o nay (khong dinh dang lai)
  // voi value doi tu ben ngoai (dinh dang lai chuoi hien thi)
  const lastEmitted = React.useRef<number | null>(value === undefined || value === null || value === "" ? null : Number(value));

  // dong bo khi gia tri doi tu ben ngoai (reset form, chon mau...)
  React.useEffect(() => {
    const incoming = value === undefined || value === null || value === "" ? null : Number(value);
    if (incoming !== lastEmitted.current) {
      lastEmitted.current = incoming;
      setText(formatValue(value, decimals));
    }
  }, [value, decimals]);

  // Chuoi nguoi dung vua go / dan -> chuoi hien thi da dinh dang + so tra ve qua onChange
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
    // Chi giu chu so va dau phay thap phan (dau cham nhom hang nghin se duoc chen lai)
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
    // Bo so 0 o dau, gioi han so chu so phan nguyen
    intPart = intPart.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, MAX_INTEGER_DIGITS);
    body = groupThousands(intPart) + (fracPart !== null ? `,${fracPart}` : "");

    const display = (negative ? "-" : "") + body;
    setText(display);

    // Doi sang so: "1234" + "5" -> 1234.5; o trong -> 0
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
