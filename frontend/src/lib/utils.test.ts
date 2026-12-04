import { afterEach, describe, expect, it } from "vitest";
import { formatCurrency, formatDate } from "./utils";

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
