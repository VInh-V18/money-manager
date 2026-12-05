/**
 * Kiem thu tich hop (API + MySQL that): Chi co dinh (cron).
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/fixed-expense.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { createUser, createWallet, balanceOf, countTransactions, today } from "../helpers/factory.js";
import { sequelize, FixedExpense } from "../../src/models/index.js";
import { generateDueFixedExpenses } from "../../src/services/fixedExpenseService.js";

afterAll(() => sequelize.close());

describe("Chi cố định (cron)", () => {
  it("chạy chồng nhau chỉ trừ tiền 1 lần mỗi kỳ", async () => {
    const { user } = await createUser();
    const w = await createWallet(user.id, { balance: 1_000_000 });
    const fe = await FixedExpense.create({
      userId: user.id, walletId: w.id, name: "Internet", amount: 250_000,
      frequency: "monthly", startDate: today(), nextDueDate: today(), autoDeduct: true,
    });

    await Promise.all([
      generateDueFixedExpenses(user.id),
      generateDueFixedExpenses(user.id),
      generateDueFixedExpenses(user.id),
    ]);

    expect(await countTransactions({ fixedExpenseId: fe.id })).toBe(1);
    expect(await balanceOf(w.id)).toBe(750_000);
    await fe.reload();
    expect(fe.lastGeneratedDate).toBe(today());
    expect(fe.nextDueDate > today()).toBe(true);
  });

  it("ví không đủ tiền: không tạo giao dịch, vẫn đẩy kỳ sau", async () => {
    const { user } = await createUser();
    const w = await createWallet(user.id, { balance: 1 });
    const fe = await FixedExpense.create({
      userId: user.id, walletId: w.id, name: "Thuê nhà", amount: 3_000_000,
      frequency: "monthly", startDate: today(), nextDueDate: today(), autoDeduct: true,
    });
    const result = await generateDueFixedExpenses(user.id);
    expect(result.warned).toBe(1);
    expect(await countTransactions({ fixedExpenseId: fe.id })).toBe(0);
    expect(await balanceOf(w.id)).toBe(1);
    await fe.reload();
    expect(fe.nextDueDate > today()).toBe(true);
  });
});
