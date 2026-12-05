/**
 * Kiem thu don vi (Vitest + jsdom): offlineQueue (IndexedDB), dong bo hang doi, transactionService.create khi mat mang.
 * Chay: cd frontend && npx vitest run src/lib/offlineQueue.test.ts
 */

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/axios", () => ({ default: { request: vi.fn(), post: vi.fn() } }));

import api from "@/lib/axios";
import { offlineQueue, isNetworkError } from "./offlineQueue";
import { syncOfflineQueue } from "./offlineSync";
import { useAuthStore } from "@/stores/useAuthStore";
import { transactionService } from "@/services/transactionService";

const mockedApi = vi.mocked(api);
const networkError = Object.assign(new Error("Network Error"), { code: "ERR_NETWORK" });
const httpError = (status: number, message = "Lỗi") => Object.assign(new Error("HTTP"), { response: { status, data: { message } } });

beforeEach(async () => {
  await offlineQueue.clear();
  vi.clearAllMocks();
  useAuthStore.setState({ user: { id: 1 } as never, accessToken: "token" });
});

describe("offlineQueue (IndexedDB)", () => {
  it("lưu, liệt kê theo thời gian tạo, cập nhật và xoá", async () => {
    const a = await offlineQueue.add({ method: "post", url: "/transactions", body: { amount: 1 }, label: "A" });
    await new Promise((r) => setTimeout(r, 5));
    const b = await offlineQueue.add({ method: "post", url: "/transactions", body: { amount: 2 }, label: "B" });
    expect((await offlineQueue.list()).map((op) => op.label)).toEqual(["A", "B"]);
    await offlineQueue.update({ ...b, status: "failed", lastError: "x" });
    expect((await offlineQueue.list())[1].status).toBe("failed");
    await offlineQueue.remove(a.id);
    expect((await offlineQueue.list()).map((op) => op.id)).toEqual([b.id]);
  });

  it("nhận biết lỗi mạng", () => {
    expect(isNetworkError(networkError)).toBe(true);
    expect(isNetworkError(httpError(400))).toBe(false);
  });
});

describe("đồng bộ hàng đợi", () => {
  it("gửi lần lượt kèm Idempotency-Key; lỗi dữ liệu -> failed; lỗi mạng -> dừng để thử lại", async () => {
    const ok = await offlineQueue.add({ userId: 1, method: "post", url: "/transactions", body: { a: 1 }, label: "ok" });
    await offlineQueue.add({ userId: 1, method: "post", url: "/transactions", body: { a: 2 }, label: "bad" });
    await offlineQueue.add({ userId: 1, method: "post", url: "/transactions", body: { a: 3 }, label: "later" });
    await offlineQueue.add({ userId: 2, method: "post", url: "/transactions", body: { a: 4 }, label: "other user" });

    mockedApi.request
      .mockResolvedValueOnce({ data: {} })
      .mockRejectedValueOnce(httpError(400, "Số dư không đủ"))
      .mockRejectedValueOnce(networkError);

    const result = await syncOfflineQueue();
    expect(result).toMatchObject({ sent: 1, failed: 1 });
    expect(mockedApi.request).toHaveBeenNthCalledWith(1, expect.objectContaining({ headers: { "Idempotency-Key": ok.id } }));
    const left = await offlineQueue.list();
    expect(left.map((op) => [op.label, op.status])).toEqual([
      ["bad", "failed"],
      ["later", "pending"],
      ["other user", "pending"],
    ]);
    expect(left[0].lastError).toBe("Số dư không đủ");
    // khong bao gio gui thao tac cua tai khoan khac
    expect(mockedApi.request).toHaveBeenCalledTimes(3);
  });

  it("chưa có phiên đăng nhập -> không gửi", async () => {
    useAuthStore.setState({ accessToken: null });
    await offlineQueue.add({ userId: 1, method: "post", url: "/transactions", body: {}, label: "x" });
    await syncOfflineQueue();
    expect(mockedApi.request).not.toHaveBeenCalled();
  });
});

describe("transactionService.create khi mất mạng", () => {
  it("xếp vào hàng đợi với chính idempotency key của giao dịch", async () => {
    mockedApi.post.mockRejectedValueOnce(networkError);
    const result = await transactionService.create({
      walletId: 3,
      type: "expense",
      amount: 45_000,
      transactionDate: "2026-12-04",
      description: "Phở",
      idempotencyKey: "fixed-key-123",
    });
    expect(result.offline).toBe(true);
    const [op] = await offlineQueue.list();
    expect(op).toMatchObject({ id: "fixed-key-123", userId: 1, label: "Phở", amount: 45_000 });
    expect(op.body).toMatchObject({ walletId: 3, idempotencyKey: "fixed-key-123" });
  });

  it("lỗi dữ liệu thì báo lỗi bình thường, không xếp hàng", async () => {
    mockedApi.post.mockRejectedValueOnce(httpError(400));
    await expect(
      transactionService.create({ walletId: 3, type: "expense", amount: 1, transactionDate: "2026-12-04" })
    ).rejects.toThrow();
    expect(await offlineQueue.list()).toHaveLength(0);
  });
});
