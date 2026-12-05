/**
 * Kiem thu tich hop (API + MySQL that): AI tools.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/ai-tools.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { createUser, createWallet, createCategory, balanceOf, today } from "../helpers/factory.js";
import { executeToolCall } from "../../src/ai/tools/index.js";
import { confirmAction } from "../../src/ai/actions.js";
import { shiftDate } from "../../src/ai/tools/helpers.js";
import { sequelize, Transaction, FixedExpense, Debt } from "../../src/models/index.js";

afterAll(() => sequelize.close());

const run = (userId, name, args = {}) => executeToolCall({ userId, sessionId: null }, { name, args });

describe("AI tools", () => {
  it("compare_periods: tính chênh lệch theo danh mục", async () => {
    const { user } = await createUser();
    const w = await createWallet(user.id, { balance: 10_000_000 });
    const food = await createCategory(user.id, "expense", { name: "Ăn uống" });
    const t = today();
    await Transaction.bulkCreate([
      { userId: user.id, walletId: w.id, categoryId: food.id, type: "expense", amount: 300_000, transactionDate: t },
      { userId: user.id, walletId: w.id, categoryId: food.id, type: "expense", amount: 100_000, transactionDate: shiftDate(t, -7) },
    ]);
    const out = await run(user.id, "compare_periods", { currentFrom: shiftDate(t, -6), currentTo: t });
    expect(out.ok).toBe(true);
    expect(out.result.current.total).toBe(300_000);
    expect(out.result.previous.total).toBe(100_000);
    expect(out.result.changePercent).toBe(200);
    expect(out.result.byCategory[0]).toMatchObject({ category: "Ăn uống", change: 200_000 });
  });

  it("forecast_cashflow: trừ các khoản cố định sắp đến hạn và cảnh báo âm", async () => {
    const { user } = await createUser();
    const w = await createWallet(user.id, { balance: 1_000_000 });
    await FixedExpense.create({
      userId: user.id, walletId: w.id, name: "Thuê nhà", amount: 3_000_000, frequency: "monthly",
      startDate: shiftDate(today(), 5), nextDueDate: shiftDate(today(), 5), autoDeduct: true,
    });
    const out = await run(user.id, "forecast_cashflow", { days: 30 });
    expect(out.ok).toBe(true);
    expect(out.result.startBalance).toBe(1_000_000);
    expect(out.result.scheduled).toEqual([
      expect.objectContaining({ date: shiftDate(today(), 5), label: "Thuê nhà", amount: -3_000_000 }),
    ]);
    expect(out.result.projectedEndBalance).toBe(-2_000_000);
    expect(out.result.goesNegativeOn).toBe(shiftDate(today(), 5));
    expect(out.result.lowestPoint).toEqual({ date: shiftDate(today(), 5), balance: -2_000_000 });
    expect(out.result.walletWarnings[0]).toMatchObject({ walletId: w.id });
  });

  it("detect_anomalies: phát hiện khoản chi bất thường và nhập trùng", async () => {
    const { user } = await createUser();
    const w = await createWallet(user.id, { balance: 50_000_000 });
    const food = await createCategory(user.id, "expense", { name: "Ăn uống" });
    const t = today();
    const base = Array.from({ length: 8 }, (_, i) => ({
      userId: user.id, walletId: w.id, categoryId: food.id, type: "expense",
      amount: 50_000 + i * 1_000, description: `bữa ${i}`, transactionDate: shiftDate(t, -40 - i),
    }));
    await Transaction.bulkCreate([
      ...base,
      { userId: user.id, walletId: w.id, categoryId: food.id, type: "expense", amount: 900_000, description: "Nhà hàng", transactionDate: shiftDate(t, -2) },
      { userId: user.id, walletId: w.id, categoryId: food.id, type: "expense", amount: 35_000, description: "Cà phê", transactionDate: shiftDate(t, -1) },
      { userId: user.id, walletId: w.id, categoryId: food.id, type: "expense", amount: 35_000, description: "cà  phê", transactionDate: t },
    ]);
    const out = await run(user.id, "detect_anomalies", { days: 30 });
    expect(out.ok).toBe(true);
    expect(out.result.unusualTransactions[0]).toMatchObject({ amount: 900_000, category: "Ăn uống" });
    expect(out.result.possibleDuplicates).toHaveLength(1);
    expect(out.result.possibleDuplicates[0].amount).toBe(35_000);
  });

  it("search_transactions: lọc theo từ khóa, sắp theo số tiền, chặn ký tự LIKE", async () => {
    const { user } = await createUser();
    const w = await createWallet(user.id);
    await Transaction.bulkCreate([
      { userId: user.id, walletId: w.id, type: "expense", amount: 20_000, description: "Grab đi làm", transactionDate: today() },
      { userId: user.id, walletId: w.id, type: "expense", amount: 80_000, description: "Grab sân bay", transactionDate: today() },
      { userId: user.id, walletId: w.id, type: "expense", amount: 99_000, description: "Ăn 100%", transactionDate: today() },
    ]);
    const grab = await run(user.id, "search_transactions", { keyword: "grab", sortBy: "amount" });
    expect(grab.result.matched).toBe(2);
    expect(grab.result.items.map((i) => i.amount)).toEqual([80_000, 20_000]);
    const pctOnly = await run(user.id, "search_transactions", { keyword: "%" });
    expect(pctOnly.result.matched).toBe(1);
  });

  it("propose_debt_payment -> xác nhận ghi nhận trả nợ và trừ ví", async () => {
    const { user } = await createUser();
    const w = await createWallet(user.id, { balance: 1_000_000 });
    const d = await Debt.create({ userId: user.id, type: "owed_by_me", personName: "Minh", amount: 500_000, borrowedDate: today() });

    const tooMuch = await executeToolCall({ userId: user.id, sessionId: null }, { name: "propose_debt_payment", args: { debtId: d.id, amount: 600_000 } });
    expect(tooMuch.ok).toBe(false);

    const out = await executeToolCall({ userId: user.id, sessionId: null }, { name: "propose_debt_payment", args: { debtId: d.id, amount: 500_000, walletId: w.id } });
    expect(out.ok).toBe(true);
    const done = await confirmAction(user.id, out.action.id);
    expect(done.result.status).toBe("paid");
    expect(await balanceOf(w.id)).toBe(500_000);
  });

  it("tool không tồn tại / JSON lỗi không làm sập agent", async () => {
    const { user } = await createUser();
    expect((await run(user.id, "drop_database")).ok).toBe(false);
    const bad = await executeToolCall({ userId: user.id }, { name: "get_budgets", args: { __invalidJson: "{oops" } });
    expect(bad.ok).toBe(false);
  });
});
