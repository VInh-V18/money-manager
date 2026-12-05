/**
 * Kiem thu don vi (unit, ham thuan; bo test van can DB vi global-setup tao schema): /qr: tach so tien va noi dung, singleLine.
 */

import { describe, it, expect } from "vitest";
import { parseQrArgs } from "../../src/services/telegram/telegramBot.js";
import { singleLine } from "../../src/utils/text.js";

describe("/qr: tách số tiền và nội dung", () => {
  it.each([
    ["50000 tien an", 50_000, "tien an"],
    ["50k cafe", 50_000, "cafe"],
    ["50 k cafe sang", 50_000, "cafe sang"],
    ["1.5tr tien nha", 1_500_000, "tien nha"],
    ["2 trieu", 2_000_000, null],
    ["120.000", 120_000, null],
    ["50k", 50_000, null],
  ])("%s", (input, amount, message) => {
    expect(parseQrArgs(input)).toEqual({ amount, message });
  });

  it("không có số tiền hợp lệ thì cả chuỗi là nội dung", () => {
    expect(parseQrArgs("50kcafe")).toEqual({ amount: null, message: "50kcafe" });
    expect(parseQrArgs("tien an")).toEqual({ amount: null, message: "tien an" });
    expect(parseQrArgs("50000tien")).toEqual({ amount: null, message: "50000tien" });
    expect(parseQrArgs("50k tiền\ncafe")).toEqual({ amount: 50_000, message: "tiền\ncafe" });
  });

  it("chuỗi dài nhiều khoảng trắng không làm regex chạy chậm", () => {
    const started = performance.now();
    parseQrArgs(`1${" ".repeat(50_000)}x`);
    parseQrArgs(`1${" ".repeat(50_000)}`);
    parseQrArgs(`1${" ".repeat(50_000)}\nx\ny`);
    expect(performance.now() - started).toBeLessThan(100);
  });
});

describe("singleLine", () => {
  it("gom xuống dòng để không giả được dòng log", () => {
    expect(singleLine("lỗi\n[INFO] giả mạo\r\nx")).toBe("lỗi ⏎ [INFO] giả mạo ⏎ x");
    expect(singleLine(undefined)).toBe("");
  });
});
