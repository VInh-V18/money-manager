/**
 * Kiem thu tich hop (API + MySQL that): Cache bao cao tu bo khi du lieu doi.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/report-cache.test.js
 */

import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { api, createUser, createWallet, createCategory, today } from "../helpers/factory.js";
import { sequelize, Transaction, ExchangeRate } from "../../src/models/index.js";
import { cachedReport, resetReportCacheForTesting } from "../../src/services/reportCache.js";

afterAll(() => sequelize.close());
beforeEach(() => resetReportCacheForTesting());

describe("Cache báo cáo tự bỏ khi dữ liệu đổi", () => {
  it("lần 2 lấy từ cache; giao dịch mới của chính người đó làm cache cũ hết hiệu lực", async () => {
    const { user } = await createUser();
    const other = await createUser();
    const wallet = await createWallet(user.id, { balance: 1_000_000 });
    const compute = vi.fn(async () => ({ total: await Transaction.sum("amount", { where: { userId: user.id } }) }));

    expect(await cachedReport(user.id, "t", { a: 1 }, compute)).toEqual({ total: null });
    await cachedReport(user.id, "t", { a: 1 }, compute);
    expect(compute).toHaveBeenCalledTimes(1);
    // tham so khac -> khoa khac
    await cachedReport(user.id, "t", { a: 2 }, compute);
    expect(compute).toHaveBeenCalledTimes(2);

    // du lieu cua nguoi khac doi -> cache cua user khong bi bo
    const otherWallet = await createWallet(other.user.id);
    await cachedReport(user.id, "t", { a: 1 }, compute);
    expect(compute).toHaveBeenCalledTimes(2);

    await Transaction.create({ userId: user.id, walletId: wallet.id, type: "expense", amount: 50_000, transactionDate: today() });
    await new Promise((r) => {
      setImmediate(r);
    });
    expect(await cachedReport(user.id, "t", { a: 1 }, compute)).toEqual({ total: 50000 });
    expect(compute).toHaveBeenCalledTimes(3);
    expect(otherWallet).toBeTruthy();
  });

  it("thay đổi trong transaction DB chỉ làm mới cache SAU khi commit", async () => {
    const { user } = await createUser();
    const wallet = await createWallet(user.id);
    const compute = vi.fn(async () => Transaction.count({ where: { userId: user.id } }));
    await cachedReport(user.id, "count", null, compute);
    await sequelize.transaction(async (dbTx) => {
      await Transaction.create({ userId: user.id, walletId: wallet.id, type: "income", amount: 1000, transactionDate: today() }, { transaction: dbTx });
      // chua commit: van la ban cache cu, khong tinh lai (tranh cache du lieu chua commit)
      expect(await cachedReport(user.id, "count", null, compute)).toBe(0);
    });
    await new Promise((r) => {
      setImmediate(r);
    });
    expect(await cachedReport(user.id, "count", null, compute)).toBe(1);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("API báo cáo luôn đúng sau khi thêm / xoá giao dịch qua API", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 5_000_000 });
    const food = await createCategory(user.id, "expense", { name: "Ăn uống" });
    const range = () => api().get(`/api/reports/range?fromDate=${today()}&toDate=${today()}`).set(auth);

    expect((await range()).body.data.summary.expense).toBe(0);
    const created = await api()
      .post("/api/transactions")
      .set(auth)
      .send({ type: "expense", amount: 120_000, walletId: wallet.id, categoryId: food.id, transactionDate: today(), description: "Lẩu" });
    expect(created.status).toBe(201);
    expect((await range()).body.data.summary.expense).toBe(120_000);
    await api().delete(`/api/transactions/${created.body.data.transaction.id}`).set(auth).expect(200);
    expect((await range()).body.data.summary.expense).toBe(0);

    const overview1 = await api().get("/api/reports/overview").set(auth);
    await ExchangeRate.create({ quote: "EUR", rate: 0.9, rateDate: today(), source: "test" });
    await new Promise((r) => {
      setImmediate(r);
    });
    const overview2 = await api().get("/api/reports/overview").set(auth);
    expect(overview2.status).toBe(200);
    expect(overview1.body.data).toBeTruthy();
  });
});
