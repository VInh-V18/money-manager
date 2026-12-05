/**
 * Kiem thu don vi (Vitest + jsdom): deep link cua app dien thoai.
 * Chay: cd frontend && npx vitest run src/lib/native.test.ts
 */

import { describe, expect, it } from "vitest";
import { routeForDeepLink } from "./native";

describe("deep link của app điện thoại", () => {
  it("widget / phím tắt mở đúng màn hình trong app", () => {
    expect(routeForDeepLink("moneymanager://quick-add")).toBe("/transactions?new=1");
    expect(routeForDeepLink("moneymanager://quick-add?voice=1")).toBe("/?quickAdd=voice");
  });

  it("bỏ qua link lạ (không cho app điều hướng tới đường dẫn tuỳ ý)", () => {
    expect(routeForDeepLink("moneymanager://admin")).toBeNull();
    expect(routeForDeepLink("https://evil.example/quick-add")).toBeNull();
    expect(routeForDeepLink("not a url")).toBeNull();
  });
});
