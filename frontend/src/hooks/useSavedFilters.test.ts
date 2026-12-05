/**
 * Kiem thu don vi (Vitest + jsdom): useSavedFilters.
 * Chay: cd frontend && npx vitest run src/hooks/useSavedFilters.test.ts
 */

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSavedFilters } from "./useSavedFilters";

const KEY = "test:saved-filters";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("useSavedFilters", () => {
  it("lưu mới nhất lên đầu, giới hạn số mục, xoá được", () => {
    const { result } = renderHook(() => useSavedFilters<{ q: string }>(KEY, 2));
    act(() => result.current.save("A", { q: "a" }));
    act(() => result.current.save("B", { q: "b" }));
    act(() => result.current.save("C", { q: "c" }));
    expect(result.current.savedFilters.map((f) => f.name)).toEqual(["C", "B"]);
    expect(JSON.parse(localStorage.getItem(KEY) || "[]")).toHaveLength(2);

    act(() => result.current.remove(result.current.savedFilters[0].id));
    expect(result.current.savedFilters.map((f) => f.name)).toEqual(["B"]);
  });

  it("localStorage hỏng / đầy vẫn dùng được trong phiên", () => {
    localStorage.setItem(KEY, "{không phải json");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    const { result } = renderHook(() => useSavedFilters<{ q: string }>(KEY));
    expect(result.current.savedFilters).toEqual([]);
    act(() => result.current.save("A", { q: "a" }));
    expect(result.current.savedFilters).toHaveLength(1);
  });
});
