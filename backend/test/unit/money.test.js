/**
 * Kiem thu don vi (unit, ham thuan; bo test van can DB vi global-setup tao schema): utils/money.
 */

import { describe, it, expect } from "vitest";
import {
  toCents,
  fromCents,
  addMoney,
  subMoney,
  mulMoney,
  compareMoney,
  roundMoney,
  isValidMoneyAmount,
  MAX_AMOUNT,
} from "../../src/utils/money.js";

describe("utils/money", () => {
  it("cộng không bị sai số dấu phẩy động", () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(addMoney(0.1, 0.2)).toBe(0.3);
    expect(addMoney("1000000.10", "0.20", 0.05)).toBe(1000000.35);
  });

  it("trừ và so sánh theo cent", () => {
    expect(subMoney(1, 0.9)).toBe(0.1);
    expect(compareMoney("100.00", 100)).toBe(0);
    expect(compareMoney(99.99, 100)).toBe(-1);
    expect(compareMoney(100.01, 100)).toBe(1);
  });

  it("làm tròn đúng các ca biên kiểu 1.005", () => {
    expect(toCents(1.005)).toBe(101);
    expect(roundMoney(2.675)).toBe(2.68);
    expect(fromCents(12345)).toBe(123.45);
  });

  it("nhân đơn giá với số lượng (lương giờ)", () => {
    expect(mulMoney(33333.33, 3)).toBe(99999.99);
    expect(mulMoney(25000, 1.5)).toBe(37500);
  });

  it("từ chối giá trị không phải số", () => {
    expect(() => toCents("abc")).toThrow();
    expect(() => toCents(Infinity)).toThrow();
  });

  it("isValidMoneyAmount", () => {
    expect(isValidMoneyAmount(1)).toBe(true);
    expect(isValidMoneyAmount(0.01)).toBe(true);
    expect(isValidMoneyAmount(0)).toBe(false);
    expect(isValidMoneyAmount(-5)).toBe(false);
    expect(isValidMoneyAmount(1.001)).toBe(false);
    expect(isValidMoneyAmount(MAX_AMOUNT + 1)).toBe(false);
  });
});
