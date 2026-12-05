/**
 * Kiem thu don vi (Vitest + jsdom): formatCurrency, formatDate, formatCompact.
 * Chay: cd frontend && npx vitest run src/lib/utils.test.ts
 */

import { afterEach, describe, expect, it } from "vitest";
import { formatCompact, formatCurrency, formatDate } from "./utils";

const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
  process.env.TZ = ORIGINAL_TZ;
});

describe("formatCurrency", () => {
  it("VND không có phần thập phân, dùng dấu chấm ngăn cách", () => {
    expect(formatCurrency(1500000)).toMatch(/^1\.500\.000\s?₫$/);
    expect(formatCurrency("2500.4")).toMatch(/^2\.500\s?₫$/);
    expect(formatCurrency(null)).toMatch(/^0\s?₫$/);
  });

  it("ngoại tệ theo mã của ví, mã lạ không làm vỡ trang", () => {
    expect(formatCurrency(12.5, "usd")).toContain("US$");
    expect(formatCurrency(12.5, "USD")).toContain("12,50");
    expect(() => formatCurrency(10, "NOTACODE")).not.toThrow();
    expect(formatCurrency(10, "NOTACODE")).toContain("NOTACODE");
  });
});

describe("formatDate", () => {
  it.each(["America/Los_Angeles", "Asia/Ho_Chi_Minh", "UTC"])(
    "chuỗi ngày thuần không bị lệch ngày ở múi giờ %s",
    (tz) => {
      process.env.TZ = tz;
      expect(formatDate("2026-12-04")).toBe("4/12/2026");
    }
  );

  it("giá trị không hợp lệ trả chuỗi rỗng", () => {
    expect(formatDate("not-a-date")).toBe("");
  });
});

describe("formatCompact", () => {
  it("rút gọn theo kiểu Việt Nam, giữ dấu âm", () => {
    expect(formatCompact(950)).toBe("950");
    expect(formatCompact(15_400)).toBe("15k");
    expect(formatCompact(1_500_000)).toBe("1,5tr");
    expect(formatCompact(2_000_000)).toBe("2tr");
    expect(formatCompact(-3_250_000)).toBe("-3,3tr");
    expect(formatCompact(1_200_000_000)).toBe("1,2 tỷ");
    expect(formatCompact(null)).toBe("0");
  });
});
