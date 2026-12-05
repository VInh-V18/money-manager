/**
 * Kiem thu tich hop (API + MySQL that): Anh chup tai chinh cho AI (/api/ai/context).
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/financial-context.test.js
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { api, createUser, createWallet, createCategory } from "../helpers/factory.js";
import { sequelize, Budget, Debt, FinancialGoal, FixedExpense } from "../../src/models/index.js";
import { addDays, formatDate, startOfMonth, today } from "../../src/utils/date.js";

afterAll(() => sequelize.close());

/** Ngay theo mui gio cua app (giong getFinancialContext), lui `back` ngay */
const day = (back = 0) => formatDate(addDays(today(), -back));

describe("Ảnh chụp tài chính cho AI (/api/ai/context)", () => {
  let auth;
  let ctx;

  beforeAll(async () => {
    const owner = await createUser();
    auth = owner.auth;
    const userId = owner.user.id;
    const main = await createWallet(userId, { name: "Chính", balance: 1_000_000 });
    await createWallet(userId, { name: "Để dành riêng", balance: 500_000, excludeFromTotal: true });
    await createWallet(userId, { name: "Đã đóng", balance: 700_000, isActive: false });
    await createWallet(userId, { name: "Gần hết", balance: 50_000 });
    await createWallet(userId, { name: "Thẻ tín dụng", balance: -20_000 });
    const salary = await createCategory(userId, "income", { name: "Lương" });
    const food = await createCategory(userId, "expense", { name: "Ăn uống" });
    const travel = await createCategory(userId, "expense", { name: "Đi lại" });

    // Hom nay (trong thang hien tai va trong 30 ngay) + 1 khoan cach 45 ngay (chi tinh vao 90 ngay)
    const txs = [
      { type: "income", amount: 3_000_000, categoryId: salary.id, transactionDate: day() },
      { type: "expense", amount: 600_000, categoryId: food.id, transactionDate: day() },
      { type: "expense", amount: 300_000, categoryId: travel.id, transactionDate: day() },
      { type: "expense", amount: 200_000, categoryId: food.id, transactionDate: day(45) },
    ];
    for (const tx of txs) {
      const res = await api().post("/api/transactions").set(auth).send({ walletId: main.id, ...tx });
      expect(res.status).toBe(201);
    }

    // Du lieu cua nguoi khac khong duoc lan vao
    const stranger = await createUser();
    const strangerWallet = await createWallet(stranger.user.id, { balance: 9_000_000 });
    await api().post("/api/transactions").set(stranger.auth)
      .send({ walletId: strangerWallet.id, type: "expense", amount: 5_000_000, transactionDate: day() });

    await Budget.create({ userId, categoryId: food.id, name: "Ăn uống tháng", amount: 700_000, period: "monthly", startDate: formatDate(startOfMonth()) });
    const fixed = { userId, walletId: main.id, startDate: day(), nextDueDate: day(-3) };
    await FixedExpense.bulkCreate([
      { ...fixed, name: "Internet", amount: 100_000, frequency: "monthly" },
      { ...fixed, name: "Gửi xe", amount: 10_000, frequency: "weekly" },
      { ...fixed, name: "Tên miền", amount: 1_200_000, frequency: "yearly" },
      { ...fixed, name: "Đã hủy", amount: 999_000, frequency: "monthly", isActive: false },
    ]);
    await Debt.bulkCreate([
      { userId, type: "owed_by_me", personName: "An", amount: 500_000, paidAmount: 100_000, borrowedDate: day(10), dueDate: day(-5) },
      { userId, type: "owed_to_me", personName: "Bình", amount: 200_000, paidAmount: 200_000, borrowedDate: day(10) },
    ]);
    await FinancialGoal.create({ userId, name: "Laptop", targetAmount: 1_000_000, currentAmount: 250_000, startDate: day() });

    const res = await api().get("/api/ai/context").set(auth);
    expect(res.status).toBe(200);
    ctx = res.body.data;
  });

  it("dòng tiền 30/90 ngày, tỉ lệ tiết kiệm và chi trung bình", () => {
    expect(ctx.totals.cashflow30).toEqual({ income: 3_000_000, expense: 900_000, net: 2_100_000, transactionCount: 3 });
    expect(ctx.totals.cashflow90).toMatchObject({ income: 3_000_000, expense: 1_100_000, transactionCount: 4 });
    expect(ctx.totals.savingRate30).toBe(70);
    expect(ctx.totals.avgDailySpend30).toBe(30_000);
  });

  it("tổng số dư chỉ tính ví đang dùng và không bị loại trừ; runway = số dư / chi mỗi ngày", () => {
    // Chinh: 1.000.000 + 3.000.000 - 600.000 - 300.000 - 200.000 = 2.900.000; + 50.000 - 20.000
    expect(ctx.totals.totalBalance).toBe(2_930_000);
    expect(ctx.totals.baseCurrency).toBe("VND");
    expect(ctx.totals.runwayDays).toBe(97);
    expect(ctx.totals.activeWalletCount).toBe(4);
  });

  it("định phí quy về tháng, bỏ khoản đã tắt", () => {
    // 100.000 + 10.000 x 4 + 1.200.000 / 12
    expect(ctx.totals.monthlyFixedExpenseEstimate).toBe(240_000);
  });

  it("tín hiệu: top danh mục chi, ngân sách sắp vượt, nợ còn lại, ví âm/ví sắp cạn", () => {
    expect(ctx.aiSignals.topExpenseCategories30).toEqual([
      { type: "expense", category: "Ăn uống", total: 600_000, count: 1, shareOfExpense: 67 },
      { type: "expense", category: "Đi lại", total: 300_000, count: 1, shareOfExpense: 33 },
    ]);
    expect(ctx.aiSignals.budgetRisks).toEqual([
      expect.objectContaining({ name: "Ăn uống tháng", spent: 600_000, amount: 700_000, remaining: 100_000, status: "warning" }),
    ]);
    expect(ctx.aiSignals.debtRisks).toEqual([
      expect.objectContaining({ personName: "An", remaining: 400_000, daysUntilDue: 5 }),
    ]);
    expect(ctx.aiSignals.negativeWallets.map((w) => w.name)).toEqual(["Thẻ tín dụng"]);
    expect(ctx.aiSignals.lowBalanceWallets.map((w) => w.name)).toEqual(["Gần hết"]);
  });

  it("mục tiêu, nợ và giao dịch gần đây đã chuẩn hóa số", () => {
    expect(ctx.goals).toEqual([expect.objectContaining({ name: "Laptop", remaining: 750_000 })]);
    expect(ctx.debts.map((d) => d.remaining).sort()).toEqual([0, 400_000]);
    expect(ctx.recentTransactions).toHaveLength(4);
    expect(ctx.recentTransactions[0]).toMatchObject({ wallet: "Chính" });
    expect(ctx.recentTransactions.every((t) => typeof t.amount === "number")).toBe(true);
  });

  it("tổng chi theo khoảng ngày (/api/ai/spending-total)", async () => {
    const all = await api().get(`/api/ai/spending-total?fromDate=${day(60)}&toDate=${day()}`).set(auth);
    expect(all.status).toBe(200);
    expect(all.body.data).toMatchObject({ total: 1_100_000, count: 3 });
    const recent = await api().get(`/api/ai/spending-total?fromDate=${day(1)}&toDate=${day()}`).set(auth);
    expect(recent.body.data).toMatchObject({ total: 900_000, count: 2 });
    const bad = await api().get(`/api/ai/spending-total?fromDate=${day()}&toDate=${day(5)}`).set(auth);
    expect(bad.status).toBe(400);
  });
});
