/**
 * Kiem thu tich hop (API + MySQL that): Giao dich & so du vi.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/transactions.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import {
  api,
  createUser,
  createWallet,
  createCategory,
  balanceOf,
  historyDelta,
  countTransactions,
  parallel,
  today,
} from "../helpers/factory.js";
import { sequelize, Transaction } from "../../src/models/index.js";

afterAll(() => sequelize.close());

const createTx = (auth, body, headers = {}) =>
  api()
    .post("/api/transactions")
    .set(auth)
    .set(headers)
    .send({ transactionDate: today(), ...body });

describe("Giao dịch & số dư ví", () => {
  it("tạo thu/chi cập nhật số dư chính xác đến cent", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id);

    expect((await createTx(auth, { walletId: w.id, type: "income", amount: 0.1 })).status).toBe(201);
    expect((await createTx(auth, { walletId: w.id, type: "income", amount: 0.2 })).status).toBe(201);
    expect(await balanceOf(w.id)).toBe(0.3);

    expect((await createTx(auth, { walletId: w.id, type: "expense", amount: 0.3 })).status).toBe(201);
    expect(await balanceOf(w.id)).toBe(0);
    expect(await historyDelta(w.id)).toBe(0);
  });

  it("chặn chi vượt số dư, cho phép khi allowNegative=true", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 100 });
    expect((await createTx(auth, { walletId: w.id, type: "expense", amount: 101 })).status).toBe(400);
    expect((await createTx(auth, { walletId: w.id, type: "expense", amount: 101, allowNegative: "false" })).status).toBe(400);
    expect((await createTx(auth, { walletId: w.id, type: "expense", amount: 101, allowNegative: true })).status).toBe(201);
    expect(await balanceOf(w.id)).toBe(-1);
  });

  it("chi đồng thời không vượt quá số dư (không race check-then-act)", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 100_000 });
    const results = await parallel(10, () =>
      createTx(auth, { walletId: w.id, type: "expense", amount: 30_000 })
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status >= 500)).toHaveLength(0);
    expect(await balanceOf(w.id)).toBe(10_000);
  });

  it("idempotency key: gửi trùng đồng thời chỉ tạo 1 giao dịch", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 1_000_000 });
    const key = `idem-${Date.now()}`;
    const results = await parallel(8, () =>
      createTx(auth, { walletId: w.id, type: "expense", amount: 50_000 }, { "Idempotency-Key": key })
    );
    expect(results.every((r) => r.status === 200 || r.status === 201)).toBe(true);
    const ids = new Set(results.map((r) => r.body.data.transaction.id));
    expect(ids.size).toBe(1);
    expect(await countTransactions({ userId: user.id })).toBe(1);
    expect(await balanceOf(w.id)).toBe(950_000);
  });

  it("xóa đồng thời 1 giao dịch chỉ hoàn tác số dư 1 lần", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 500_000 });
    const res = await createTx(auth, { walletId: w.id, type: "expense", amount: 200_000 });
    const id = res.body.data.transaction.id;
    expect(await balanceOf(w.id)).toBe(300_000);

    const results = await parallel(6, () => api().delete(`/api/transactions/${id}`).set(auth));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 404)).toHaveLength(5);
    expect(await balanceOf(w.id)).toBe(500_000);
  });

  it("khôi phục đồng thời chỉ áp dụng lại 1 lần", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 100_000 });
    const id = (await createTx(auth, { walletId: w.id, type: "income", amount: 40_000 })).body.data.transaction.id;
    await api().delete(`/api/transactions/${id}`).set(auth);
    expect(await balanceOf(w.id)).toBe(100_000);

    const results = await parallel(5, () => api().post(`/api/transactions/${id}/restore`).set(auth));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await balanceOf(w.id)).toBe(140_000);
  });

  it("sửa giao dịch đổi ví + đổi số tiền", async () => {
    const { user, auth } = await createUser();
    const a = await createWallet(user.id, { balance: 1_000_000 });
    const b = await createWallet(user.id, { balance: 1_000_000 });
    const id = (await createTx(auth, { walletId: a.id, type: "expense", amount: 100_000 })).body.data.transaction.id;

    const res = await api().put(`/api/transactions/${id}`).set(auth).send({ walletId: b.id, amount: 250_000 });
    expect(res.status).toBe(200);
    expect(await balanceOf(a.id)).toBe(1_000_000);
    expect(await balanceOf(b.id)).toBe(750_000);
    expect(await historyDelta(a.id)).toBe(0);
    expect(await historyDelta(b.id)).toBe(-250_000);
  });

  it("sửa đồng thời nhiều lần vẫn nhất quán với lịch sử", async () => {
    const { user, auth } = await createUser();
    const a = await createWallet(user.id, { balance: 1_000_000 });
    const b = await createWallet(user.id, { balance: 1_000_000 });
    const id = (await createTx(auth, { walletId: a.id, type: "expense", amount: 10_000 })).body.data.transaction.id;

    const results = await parallel(12, (i) =>
      api()
        .put(`/api/transactions/${id}`)
        .set(auth)
        .send({ walletId: i % 2 ? a.id : b.id, amount: 10_000 + i * 1_000 })
    );
    expect(results.filter((r) => r.status >= 500)).toHaveLength(0);

    const tx = await Transaction.findByPk(id);
    const final = Number(tx.amount);
    const expectedA = tx.walletId === a.id ? 1_000_000 - final : 1_000_000;
    const expectedB = tx.walletId === b.id ? 1_000_000 - final : 1_000_000;
    expect(await balanceOf(a.id)).toBe(expectedA);
    expect(await balanceOf(b.id)).toBe(expectedB);
  });

  it("không cho sửa/xóa giao dịch của người khác", async () => {
    const owner = await createUser();
    const attacker = await createUser();
    const w = await createWallet(owner.user.id, { balance: 100 });
    const id = (await createTx(owner.auth, { walletId: w.id, type: "expense", amount: 10 })).body.data.transaction.id;

    expect((await api().delete(`/api/transactions/${id}`).set(attacker.auth)).status).toBe(403);
    expect((await api().put(`/api/transactions/${id}`).set(attacker.auth).send({ amount: 1 })).status).toBe(403);
    expect(await balanceOf(w.id)).toBe(90);
  });

  it("đổi loại thu/chi phải khớp danh mục hiện tại", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 100_000 });
    const food = await createCategory(user.id, "expense");
    const id = (await createTx(auth, { walletId: w.id, type: "expense", amount: 10_000, categoryId: food.id })).body.data.transaction.id;
    const res = await api().put(`/api/transactions/${id}`).set(auth).send({ type: "income" });
    expect(res.status).toBe(400);
    expect(await balanceOf(w.id)).toBe(90_000);
  });

  it("lương theo giờ: tính đúng cent và kiểm tra danh mục", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id);
    const expenseCat = await createCategory(user.id, "expense");

    const bad = await api().post("/api/transactions/hourly-wage").set(auth).send({
      walletId: w.id, categoryId: expenseCat.id, hourlyRate: 33333.33, numberOfHours: 3, workDate: today(),
    });
    expect(bad.status).toBe(400);

    const okRes = await api().post("/api/transactions/hourly-wage").set(auth).send({
      walletId: w.id, hourlyRate: 33333.33, numberOfHours: 3, workDate: today(),
    });
    expect(okRes.status).toBe(201);
    expect(await balanceOf(w.id)).toBe(99_999.99);
  });

  it("validation: số tiền quá lớn trả 400 thay vì lỗi DB 500", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id);
    const res = await createTx(auth, { walletId: w.id, type: "income", amount: 1e17 });
    expect(res.status).toBe(400);
  });

  it("lọc hasReceipt=false trả đúng giao dịch không có hóa đơn", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id);
    await createTx(auth, { walletId: w.id, type: "income", amount: 1, receiptUrl: "/uploads/a.png" });
    await createTx(auth, { walletId: w.id, type: "income", amount: 2 });
    const res = await api().get("/api/transactions?hasReceipt=false").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(1);
    expect(Number(res.body.data.items[0].amount)).toBe(2);
  });
});
