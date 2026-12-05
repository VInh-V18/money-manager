/**
 * Kiem thu don vi (unit, ham thuan; bo test van can DB vi global-setup tao schema): toBool (cot BOOLEAN tu raw query).
 */

import { describe, it, expect } from "vitest";
import { toBool } from "../../src/utils/flags.js";

describe("toBool (cột BOOLEAN từ raw query)", () => {
  it("MySQL 0/1 và chuỗi đều đọc đúng", () => {
    expect([true, 1, "1", "true"].map((v) => toBool(v))).toEqual([true, true, true, true]);
    expect([false, 0, "0", "false", ""].map((v) => toBool(v, true))).toEqual([false, false, false, false, false]);
  });

  it("null/undefined dùng giá trị mặc định", () => {
    expect(toBool(null)).toBe(false);
    expect(toBool(undefined, true)).toBe(true);
  });
});
