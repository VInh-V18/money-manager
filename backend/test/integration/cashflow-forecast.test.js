/**
 * Kiem thu tich hop (API + MySQL that): Du bao dong tien.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/cashflow-forecast.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { api, createUser, createWallet, today } from "../helpers/factory.js";
import { sequelize, Transaction, FixedExpense, Notification } from "../../src/models/index.js";
import { forecastCashflow } from "../../src/services/cashflowForecastService.js";
import { cashflowAlertJob } from "../../src/jobs/cronJobs.js";
import { executeToolCall } from "../../src/ai/tools/index.js";
import { addDays, formatDate, parseDateOnly } from "../../src/utils/date.js";

afterAll(() => sequelize.close());

const day = (n) => formatDate(addDays(parseDateOnly(today()), n));

describe("Dự báo dòng tiền", () => {
  it("chỉ có chi cố định: số dư giảm đúng các kỳ đến hạn trong khoảng dự báo", async () => {
    const { user } = await createUser();
    const w = await createWallet(user.id, { balance: 1_000_000 });
    await FixedExpense.create({
      userId: user.id, walletId: w.id, name: "Internet", amount: 300_000, frequency: "monthly",
      startDate: day(5), nextDueDate: day(5), autoDeduct: true,
    });
    const f = await forecastCashflow(user.id, { days: 60 });
    expect(f.points).toHaveLength(60);
    expect(f.startBalance).toBe(1_000_000);
    const due = f.scheduled.filter((e) => e.label === "Internet");
    expect(due.length).toBeGreaterThanOrEqual(2);
    expect(f.endBalance).toBe(1_000_000 - 300_000 * due.length);
    expect(f.points.find((p) => p.date === day(5)).events[0]).toMatchObject({ label: "Internet", amount: -300_000 });
    expect(f.goesNegativeOn).toBeNull();
    expect(f.assumptions.reliability).toBe("low");
  });

  it("lương + tiền nhà lặp lại + chi tiêu hằng ngày; cảnh báo ví thiếu tiền cho khoản tự trừ", async () => {
    const { user } = await createUser();
    const bank = await createWallet(user.id, { name: "Ngân hàng", balance: 2_000_000 });
    const rows = [];
    for (const d of [92, 62, 31]) rows.push({ type: "income", amount: 15_000_000, description: "Lương công ty", transactionDate: day(-d) });
    for (const d of [88, 58, 28]) rows.push({ type: "expense", amount: 6_000_000, description: "Tiền nhà", transactionDate: day(-d) });
    for (let d = 1; d <= 60; d += 1) rows.push({ type: "expense", amount: 150_000 + (d % 4) * 20_000, description: `Ăn uống ${d % 7 === 0 ? "cuối tuần" : "trưa"}`, transactionDate: day(-d) });
    await Transaction.bulkCreate(rows.map((r) => ({ ...r, userId: user.id, walletId: bank.id })));
    // hoc phi tu tru tu vi rieng (luong ve vi ngan hang, khong ve vi nay)
    const tuition = await createWallet(user.id, { name: "Ví học phí", balance: 2_000_000 });
    await FixedExpense.create({
      userId: user.id, walletId: tuition.id, name: "Học phí", amount: 2_500_000, frequency: "monthly",
      startDate: day(3), nextDueDate: day(3), autoDeduct: true,
    });

    const f = await forecastCashflow(user.id, { days: 45 });
    const salary = f.scheduled.filter((e) => e.label === "Lương công ty");
    expect(salary.length).toBeGreaterThanOrEqual(1);
    expect(salary[0].amount).toBe(15_000_000);
    expect(f.scheduled.some((e) => e.label === "Tiền nhà" && e.amount === -6_000_000)).toBe(true);
    // chi tieu bien doi ~ 180k/ngay da duoc tinh, khong tinh trung luong/tien nha
    expect(f.assumptions.avgDailyVariableExpense).toBeGreaterThan(100_000);
    expect(f.assumptions.avgDailyVariableIncome).toBe(0);
    expect(f.walletWarnings).toHaveLength(1);
    expect(f.walletWarnings[0]).toMatchObject({ walletId: tuition.id, label: "Học phí", shortfall: 500_000 });
    // luong ve truoc khi het tien -> tong so du khong am
    expect(f.startBalance).toBe(4_000_000);
    expect(f.lowest.balance).toBeLessThanOrEqual(4_000_000);
    expect(f.goesNegativeOn).toBeNull();
    expect(f.points.some((p) => p.events.some((e) => e.kind === "recurring_income"))).toBe(true);
  });

  it("API + công cụ AI trả kết quả rút gọn; cron cảnh báo 1 lần mỗi tuần", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 100_000 });
    await Transaction.create({ userId: user.id, walletId: w.id, type: "expense", amount: 50_000, transactionDate: day(-1), description: "Mua sắm" });
    await FixedExpense.create({
      userId: user.id, walletId: w.id, name: "Bảo hiểm", amount: 900_000, frequency: "monthly",
      startDate: day(4), nextDueDate: day(4), autoDeduct: true,
    });
    const res = await api().get("/api/reports/cashflow-forecast?days=500").set(auth).expect(200);
    expect(res.body.data.horizon.days).toBe(90);

    const tool = await executeToolCall({ userId: user.id }, { name: "forecast_cashflow", args: { days: 14 } });
    expect(tool.ok).toBe(true);
    expect(tool.result.goesNegativeOn).toBeTruthy();
    expect(tool.result.checkpoints.length).toBeGreaterThan(0);
    expect(tool.result.points).toBeUndefined();

    const first = await cashflowAlertJob();
    expect(first.alerted).toBeGreaterThanOrEqual(1);
    await cashflowAlertJob();
    const notes = await Notification.findAll({ where: { userId: user.id, type: "low_balance" } });
    expect(notes.filter((n) => n.title.includes("dòng tiền"))).toHaveLength(1);
  });
});
