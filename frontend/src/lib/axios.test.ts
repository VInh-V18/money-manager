/**
 * Kiem thu don vi (Vitest + jsdom): getErrorMessage.
 * Chay: cd frontend && npx vitest run src/lib/axios.test.ts
 */

import { describe, expect, it } from "vitest";
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import { getErrorMessage } from "./axios";

const errorWith = (status: number, data: unknown, headers: Record<string, string> = {}) => {
  const response = {
    status,
    data,
    headers: new AxiosHeaders(headers),
    statusText: "",
    config: { headers: new AxiosHeaders() },
  } as AxiosResponse;
  return new AxiosError("Request failed", "ERR", undefined, undefined, response);
};

describe("getErrorMessage", () => {
  it("lỗi nghiệp vụ trả nguyên thông báo server", () => {
    expect(getErrorMessage(errorWith(400, { message: "Số dư không đủ" }))).toBe("Số dư không đủ");
  });

  it("lỗi 5xx kèm mã lỗi rút gọn để người dùng báo lại", () => {
    const msg = getErrorMessage(errorWith(500, { message: "Lỗi server", requestId: "abcdef12-3456" }));
    expect(msg).toBe("Lỗi server (Mã lỗi: abcdef12)");
    const fromHeader = getErrorMessage(errorWith(502, {}, { "x-request-id": "0123456789" }));
    expect(fromHeader).toContain("Mã lỗi: 01234567");
  });

  it("lỗi không phải axios", () => {
    expect(getErrorMessage(new Error("x"))).toBe("x");
    expect(getErrorMessage("??", "fallback")).toBe("fallback");
  });
});
