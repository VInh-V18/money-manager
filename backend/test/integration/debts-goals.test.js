/**
 * Kiem thu tich hop (API + MySQL that): Tra no, Muc tieu tiet kiem.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/debts-goals.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { api, createUser, createWallet, balanceOf, parallel, today } from "../helpers/factory.js";
import { sequelize, Debt, FinancialGoal } from "../../src/models/index.js";

afterAll(() => sequelize.close());

describe("Trả nợ", () => {
  it("trả nợ có ví: trừ ví + cập nhật paidAmount", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 1_000_000 });
    const d = await Debt.create({
      userId: user.id, type: "owed_by_me", personName: "An", amount: 300_000, borrowedDate: today(),
    });
    const res = await api().post(`/api/debts/${d.id}/pay`).set(auth)
      .send({ amount: 300_000, walletId: w.id, payDate: today() });
    expect(res.status).toBe(200);
    expect(res.body.data.debt.status).toBe("paid");
    expect(await balanceOf(w.id)).toBe(700_000);
  });

  it("trả đồng thời không vượt tổng nợ và không trừ ví thừa", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 1_000_000 });
    const d = await Debt.create({
      userId: user.id, type: "owed_by_me", personName: "Bình", amount: 100_000, borrowedDate: today(),
    });
    const results = await parallel(6, () =>
      api().post(`/api/debts/${d.id}/pay`).set(auth).send({ amount: 40_000, walletId: w.id, payDate: today() })
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(2);
    expect(results.filter((r) => r.status >= 500)).toHaveLength(0);
    await d.reload();
    expect(Number(d.paidAmount)).toBe(80_000);
    expect(await balanceOf(w.id)).toBe(920_000);
  });

  it("ví không đủ tiền thì không ghi nhận đã trả (rollback cả 2)", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 10 });
    const d = await Debt.create({
      userId: user.id, type: "owed_by_me", personName: "Chi", amount: 100, borrowedDate: today(),
    });
    const res = await api().post(`/api/debts/${d.id}/pay`).set(auth).send({ amount: 50, walletId: w.id, payDate: today() });
    expect(res.status).toBe(400);
    await d.reload();
    expect(Number(d.paidAmount)).toBe(0);
  });
});

describe("Mục tiêu tiết kiệm", () => {
  it("nạp đồng thời không mất cập nhật", async () => {
    const { user, auth } = await createUser();
    const g = await FinancialGoal.create({
      userId: user.id, name: "Laptop", targetAmount: 1_000_000, startDate: today(),
    });
    const results = await parallel(10, () => api().post(`/api/goals/${g.id}/add`).set(auth).send({ amount: 10_000.1 }));
    expect(results.every((r) => r.status === 200)).toBe(true);
    await g.reload();
    expect(Number(g.currentAmount)).toBe(100_001);
  });

  it("rút đồng thời không âm", async () => {
    const { user, auth } = await createUser();
    const g = await FinancialGoal.create({
      userId: user.id, name: "Du lịch", targetAmount: 1_000_000, currentAmount: 100_000, startDate: today(),
    });
    const results = await parallel(5, () => api().post(`/api/goals/${g.id}/withdraw`).set(auth).send({ amount: 30_000 }));
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    await g.reload();
    expect(Number(g.currentAmount)).toBe(10_000);
  });

  it("đạt mục tiêu thì chuyển completed", async () => {
    const { user, auth } = await createUser();
    const g = await FinancialGoal.create({
      userId: user.id, name: "Quỹ", targetAmount: 100, currentAmount: 90, startDate: today(),
    });
    const res = await api().post(`/api/goals/${g.id}/add`).set(auth).send({ amount: 10 });
    expect(res.body.data.goal.status).toBe("completed");
  });
});
