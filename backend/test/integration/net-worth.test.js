/**
 * Kiem thu tich hop (API + MySQL that): Tai san rong.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/net-worth.test.js
 */

import { describe, it, expect, afterAll, beforeEach } from "vitest";
import { api, createUser, createWallet, today } from "../helpers/factory.js";
import { sequelize, Debt, ExchangeRate, NetWorthSnapshot } from "../../src/models/index.js";
import { invalidateRateCache, saveRates } from "../../src/services/currencyService.js";
import { snapshotAllUsers } from "../../src/services/netWorthService.js";

afterAll(() => sequelize.close());
beforeEach(async () => {
  await ExchangeRate.destroy({ where: {} });
  invalidateRateCache();
});

describe("Tài sản ròng", () => {
  it("ví + tài sản + phải thu − khoản vay − nợ; quy đổi ngoại tệ; bỏ ví không tính vào tổng", async () => {
    await saveRates({ USD: 1, VND: 25000 }, { date: today() });
    const { user, auth } = await createUser();
    await createWallet(user.id, { balance: 10_000_000 });
    await createWallet(user.id, { currency: "USD", balance: 100 });
    await createWallet(user.id, { balance: 99_000_000, excludeFromTotal: true });
    await api().post("/api/net-worth/items").set(auth).send({ kind: "asset", category: "real_estate", name: "Căn hộ", value: 2_000_000_000 }).expect(201);
    await api().post("/api/net-worth/items").set(auth).send({ kind: "asset", category: "investment", name: "Cổ phiếu Mỹ", value: 400, currency: "usd" }).expect(201);
    await api().post("/api/net-worth/items").set(auth).send({ kind: "liability", category: "mortgage", name: "Vay mua nhà", value: 1_200_000_000 }).expect(201);
    await Debt.create({ userId: user.id, type: "owed_to_me", personName: "Lan", amount: 500_000, paidAmount: 100_000, borrowedDate: today() });
    await Debt.create({ userId: user.id, type: "owed_by_me", personName: "Minh", amount: 300_000, borrowedDate: today() });
    await Debt.create({ userId: user.id, type: "owed_by_me", personName: "Đã trả", amount: 9_000_000, paidAmount: 9_000_000, status: "paid", borrowedDate: today() });

    const { current, items, history } = (await api().get("/api/net-worth").set(auth).expect(200)).body.data;
    expect(current).toMatchObject({
      currency: "VND",
      wallets: 12_500_000,
      assets: 2_010_000_000,
      receivables: 400_000,
      liabilities: 1_200_000_000,
      payables: 300_000,
      netWorth: 12_500_000 + 2_010_000_000 + 400_000 - 1_200_000_000 - 300_000,
      unconverted: [],
    });
    expect(current.byCategory).toMatchObject({ real_estate: 2_000_000_000, investment: 10_000_000, mortgage: 1_200_000_000 });
    expect(items.find((i) => i.name === "Cổ phiếu Mỹ").currency).toBe("USD");
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ month: today().slice(0, 7), netWorth: current.netWorth });
  });

  it("sửa giá trị cập nhật dòng tháng hiện tại; tắt mục thì không tính; thiếu tỷ giá -> báo chưa quy đổi", async () => {
    const { user, auth } = await createUser();
    await createWallet(user.id, { balance: 1_000_000 });
    const car = (await api().post("/api/net-worth/items").set(auth).send({ kind: "asset", category: "vehicle", name: "Xe máy", value: 30_000_000 }).expect(201)).body.data.item;
    await api().put(`/api/net-worth/items/${car.id}`).set(auth).send({ value: 25_000_000 }).expect(200);
    let snap = await NetWorthSnapshot.findOne({ where: { userId: user.id } });
    expect(Number(snap.netWorth)).toBe(26_000_000);
    await api().put(`/api/net-worth/items/${car.id}`).set(auth).send({ isActive: false }).expect(200);
    snap = await snap.reload();
    expect(Number(snap.netWorth)).toBe(1_000_000);
    expect(await NetWorthSnapshot.count({ where: { userId: user.id } })).toBe(1);

    await api().post("/api/net-worth/items").set(auth).send({ kind: "asset", name: "Vàng", value: 2, currency: "EUR" }).expect(201);
    const { current } = (await api().get("/api/net-worth").set(auth).expect(200)).body.data;
    expect(current.unconverted).toEqual(["EUR"]);
    expect(current.netWorth).toBe(1_000_000);
  });

  it("chặn dữ liệu sai và mục của người khác; job chốt tháng cho mọi người dùng", async () => {
    const a = await createUser();
    const b = await createUser();
    await createWallet(a.user.id, { balance: 5 });
    await api().post("/api/net-worth/items").set(a.auth).send({ kind: "asset", category: "mortgage", name: "x", value: 1 }).expect(400);
    await api().post("/api/net-worth/items").set(a.auth).send({ kind: "asset", name: "x", value: -1 }).expect(400);
    await api().post("/api/net-worth/items").set(a.auth).send({ kind: "asset", name: "x", value: 1, currency: "ABC" }).expect(400);
    const item = (await api().post("/api/net-worth/items").set(a.auth).send({ kind: "liability", name: "Thẻ tín dụng", category: "credit_card", value: 1 }).expect(201)).body.data.item;
    await api().put(`/api/net-worth/items/${item.id}`).set(b.auth).send({ value: 2 }).expect(404);
    await api().delete(`/api/net-worth/items/${item.id}`).set(b.auth).expect(404);
    await api().delete(`/api/net-worth/items/${item.id}`).set(a.auth).expect(200);

    await NetWorthSnapshot.destroy({ where: { userId: a.user.id } });
    const result = await snapshotAllUsers();
    expect(result.saved).toBeGreaterThanOrEqual(1);
    expect(await NetWorthSnapshot.count({ where: { userId: a.user.id } })).toBe(1);
    // nguoi chua co vi / tai san -> khong tao dong rong
    expect(await NetWorthSnapshot.count({ where: { userId: b.user.id } })).toBe(0);
  });
});
