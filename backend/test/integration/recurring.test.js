/**
 * Kiem thu tich hop (API + MySQL that): Phat hien khoan lap lai.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/recurring.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { api, createUser, createWallet, createCategory, today } from "../helpers/factory.js";
import { sequelize, Transaction, FixedExpense } from "../../src/models/index.js";
import { detectRecurring, normalizeDescription } from "../../src/services/recurringService.js";
import { executeToolCall } from "../../src/ai/tools/index.js";
import { confirmAction } from "../../src/ai/actions.js";
import { addDays, formatDate, parseDateOnly } from "../../src/utils/date.js";

afterAll(() => sequelize.close());

const daysAgo = (n) => formatDate(addDays(parseDateOnly(today()), -n));

const seed = async (userId, walletId, list) =>
  Transaction.bulkCreate(
    list.map(([days, amount, description, extra = {}]) => ({
      userId,
      walletId,
      type: "expense",
      amount,
      description,
      transactionDate: daysAgo(days),
      ...extra,
    }))
  );

const setup = async () => {
  const { user, auth } = await createUser();
  const wallet = await createWallet(user.id, { balance: 50_000_000 });
  const cat = await createCategory(user.id, "expense", { name: "Giải trí" });
  // Netflix hang thang (so tien on dinh)
  await seed(user.id, wallet.id, [
    [121, 260_000, "Netflix tháng 8", { categoryId: cat.id }],
    [91, 260_000, "Netflix tháng 9", { categoryId: cat.id }],
    [60, 260_000, "Netflix tháng 10", { categoryId: cat.id }],
    [30, 260_000, "Netflix tháng 11", { categoryId: cat.id }],
    [1, 260_000, "Netflix tháng 12", { categoryId: cat.id }],
  ]);
  // ca phe moi ngay -> khong phai khoan co dinh theo tuan/thang
  await seed(user.id, wallet.id, Array.from({ length: 20 }, (_, i) => [i, 30_000 + (i % 3) * 5_000, "Cà phê"]));
  // di cho hang tuan nhung so tien dao dong manh
  await seed(user.id, wallet.id, [[35, 100_000, "Đi chợ"], [28, 480_000, "Đi chợ"], [21, 150_000, "Đi chợ"], [14, 520_000, "Đi chợ"], [7, 90_000, "Đi chợ"]]);
  // goi da huy tu lau
  await seed(user.id, wallet.id, [[190, 99_000, "Spotify"], [160, 99_000, "Spotify"], [130, 99_000, "Spotify"], [100, 99_000, "Spotify"]]);
  // tap gym hang tuan
  await seed(user.id, wallet.id, [[29, 50_000, "Gym"], [22, 50_000, "Gym"], [15, 55_000, "Gym"], [8, 50_000, "Gym"], [1, 50_000, "Gym"]]);
  return { user, auth, wallet, cat };
};

describe("Phát hiện khoản lặp lại", () => {
  it("chuẩn hoá mô tả: bỏ dấu, số, từ chỉ kỳ", () => {
    expect(normalizeDescription("Tiền điện THÁNG 10/2026!")).toBe("tien dien");
    expect(normalizeDescription("Đóng học phí kỳ 2")).toBe("dong hoc phi");
  });

  it("gợi ý Netflix (tháng) và Gym (tuần); bỏ qua cà phê, đi chợ dao động, gói đã huỷ", async () => {
    const { user, wallet, cat } = await setup();
    const items = await detectRecurring(user.id, { type: "expense" });
    const names = items.map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining([expect.stringContaining("Netflix"), "Gym"]));
    expect(names.some((n) => /Cà phê|Đi chợ|Spotify/.test(n))).toBe(false);

    const netflix = items.find((s) => s.name.startsWith("Netflix"));
    expect(netflix).toMatchObject({
      frequency: "monthly",
      amount: 260_000,
      occurrences: 5,
      walletId: wallet.id,
      categoryId: cat.id,
      categoryName: "Giải trí",
    });
    expect(netflix.nextExpectedDate > today()).toBe(true);
    expect(items.find((s) => s.name === "Gym")).toMatchObject({ frequency: "weekly", amount: 50_000 });
  });

  it("bỏ qua gợi ý và chấp nhận gợi ý -> tạo khoản chi cố định không tự trừ", async () => {
    const { auth } = await setup();
    const list = await api().get("/api/fixed-expenses/suggestions").set(auth).expect(200);
    const gym = list.body.data.items.find((s) => s.name === "Gym");
    const netflix = list.body.data.items.find((s) => s.name.startsWith("Netflix"));

    await api().post("/api/fixed-expenses/suggestions/dismiss").set(auth).send({ key: gym.key }).expect(200);
    const res = await api().post("/api/fixed-expenses/suggestions/accept").set(auth).send({ key: netflix.key }).expect(201);
    const fe = await FixedExpense.findByPk(res.body.data.fixedExpense.id);
    expect(fe).toMatchObject({ frequency: "monthly", autoDeduct: false });
    expect(Number(fe.amount)).toBe(260_000);
    expect(fe.nextDueDate >= today()).toBe(true);

    const after = await api().get("/api/fixed-expenses/suggestions").set(auth).expect(200);
    expect(after.body.data.items.map((s) => s.name)).toEqual([]);
    await api().post("/api/fixed-expenses/suggestions/accept").set(auth).send({ key: netflix.key }).expect(404);
  });

  it("khoản đã có chi cố định tương ứng không được gợi ý lại", async () => {
    const { user, wallet } = await setup();
    await FixedExpense.create({
      userId: user.id, walletId: wallet.id, name: "Phí tập gym", amount: 50_000, frequency: "weekly",
      startDate: today(), nextDueDate: today(), autoDeduct: false,
    });
    const items = await detectRecurring(user.id, { type: "expense" });
    expect(items.map((s) => s.name)).not.toContain("Gym");
  });

  it("phát hiện lương hằng tháng khi hỏi khoản thu", async () => {
    const { user } = await createUser();
    const w = await createWallet(user.id);
    await Transaction.bulkCreate(
      [95, 64, 34, 3].map((d) => ({ userId: user.id, walletId: w.id, type: "income", amount: 15_000_000, description: "Lương công ty", transactionDate: daysAgo(d) }))
    );
    const items = await detectRecurring(user.id, { type: "income" });
    expect(items[0]).toMatchObject({ type: "income", name: "Lương công ty", frequency: "monthly" });
  });

  it("AI: tìm khoản lặp lại rồi đề xuất tạo chi cố định, chỉ tạo khi người dùng xác nhận", async () => {
    const { user, wallet, cat } = await setup();
    const found = await executeToolCall({ userId: user.id }, { name: "find_recurring_payments", args: {} });
    expect(found.ok).toBe(true);
    const netflix = found.result.items.find((s) => s.name.startsWith("Netflix"));
    expect(netflix.key).toBeTruthy();

    const proposed = await executeToolCall(
      { userId: user.id },
      {
        name: "propose_fixed_expense",
        args: { name: "Netflix", amount: 260_000, walletId: wallet.id, categoryId: cat.id, frequency: "monthly", startDate: netflix.nextExpectedDate },
      }
    );
    expect(proposed.ok).toBe(true);
    expect(await FixedExpense.count({ where: { userId: user.id } })).toBe(0);
    await confirmAction(user.id, proposed.action.id);
    const fe = await FixedExpense.findOne({ where: { userId: user.id } });
    expect(fe).toMatchObject({ name: "Netflix", autoDeduct: false, frequency: "monthly" });

    const bad = await executeToolCall({ userId: user.id }, { name: "propose_fixed_expense", args: { name: "X", amount: 1, walletId: wallet.id, frequency: "custom", startDate: today() } });
    expect(bad.ok).toBe(false);
  });
});
