/**
 * Kiem thu tich hop (API + MySQL that): Ty gia, Vi ngoai te.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/multi-currency.test.js
 */

import { describe, it, expect, afterAll, beforeEach } from "vitest";
import { api, createUser, createWallet, createCategory, balanceOf, today } from "../helpers/factory.js";
import { sequelize, ExchangeRate, Transaction, WalletTransfer, Budget, Debt } from "../../src/models/index.js";
import {
  saveRates,
  getConversionRate,
  fetchLatestRates,
  backfillBaseAmounts,
  invalidateRateCache,
} from "../../src/services/currencyService.js";
import { fxRatesJob } from "../../src/jobs/cronJobs.js";

afterAll(() => sequelize.close());

beforeEach(async () => {
  await ExchangeRate.destroy({ where: {} });
  invalidateRateCache();
});

const RATES = { VND: 25_000, EUR: 0.8, JPY: 150 };

const addTx = (auth, body) =>
  api()
    .post("/api/transactions")
    .set(auth)
    .send({ type: "expense", transactionDate: today(), ...body });

describe("Tỷ giá", () => {
  it("quy đổi qua gốc USD, chỉ lưu tiền tệ hỗ trợ", async () => {
    const saved = await saveRates({ ...RATES, XYZ: 5, USD: 1 });
    expect(saved).toBe(3);
    expect(await getConversionRate("USD", "VND")).toBe(25_000);
    expect(await getConversionRate("EUR", "VND")).toBeCloseTo(31_250, 6);
    expect(await getConversionRate("VND", "VND")).toBe(1);
    expect(await getConversionRate("THB", "VND")).toBeNull();
  });

  it("lấy tỷ giá từ API (mock), đổi gốc nếu API không dùng USD", async () => {
    const fakeFetch = async () => ({
      ok: true,
      json: async () => ({ base_code: "EUR", rates: { EUR: 1, USD: 1.25, VND: 31_250 } }),
    });
    const result = await fetchLatestRates({ fetchImpl: fakeFetch });
    expect(result.saved).toBe(2); // EUR, VND (USD la goc)
    expect(await getConversionRate("USD", "VND")).toBeCloseTo(25_000, 6);
    await expect(fetchLatestRates({ fetchImpl: async () => ({ ok: false, status: 503 }) })).rejects.toThrow("503");
  });
});

describe("Ví ngoại tệ", () => {
  it("tổng số dư quy đổi về tiền tệ chính, tách theo loại tiền, báo loại chưa có tỷ giá", async () => {
    await saveRates(RATES);
    const { user, auth } = await createUser();
    await createWallet(user.id, { balance: 1_000_000 });
    await createWallet(user.id, { balance: 100, currency: "USD" });
    await createWallet(user.id, { balance: 50, currency: "THB" }); // chua co ty gia

    const res = await api().get("/api/wallets").set(auth).expect(200);
    expect(res.body.data).toMatchObject({
      baseCurrency: "VND",
      totalBalance: 3_500_000,
      balancesByCurrency: { VND: 1_000_000, USD: 100, THB: 50 },
      unconverted: ["THB"],
    });
  });

  it("giao dịch ví USD có baseAmount theo tỷ giá; báo cáo và ngân sách dùng số quy đổi", async () => {
    await saveRates(RATES);
    const { user, auth } = await createUser();
    const usd = await createWallet(user.id, { balance: 500, currency: "USD" });
    const cat = await createCategory(user.id, "expense");
    const res = await addTx(auth, { walletId: usd.id, amount: 12.5, categoryId: cat.id }).expect(201);
    const tx = await Transaction.findByPk(res.body.data.transaction.id);
    expect(Number(tx.baseAmount)).toBe(312_500);
    expect(Number(tx.fxRate)).toBe(25_000);
    expect(await balanceOf(usd.id)).toBe(487.5); // so du vi tinh bang USD

    const overview = await api().get("/api/reports/overview").set(auth).expect(200);
    expect(overview.body.data.monthExpense).toBe(312_500);
  });

  it("giao dịch tạo khi chưa có tỷ giá được quy đổi bù khi có tỷ giá", async () => {
    const { user, auth } = await createUser();
    const eur = await createWallet(user.id, { balance: 100, currency: "EUR" });
    const res = await addTx(auth, { walletId: eur.id, amount: 10 }).expect(201);
    expect((await Transaction.findByPk(res.body.data.transaction.id)).baseAmount).toBeNull();

    await saveRates(RATES);
    expect(await backfillBaseAmounts({ userId: user.id })).toBe(1);
    expect(Number((await Transaction.findByPk(res.body.data.transaction.id)).baseAmount)).toBe(312_500);
  });

  it("ngân sách nghiêm ngặt so sánh theo số đã quy đổi", async () => {
    await saveRates(RATES);
    const { user, auth } = await createUser();
    const usd = await createWallet(user.id, { balance: 1000, currency: "USD" });
    const cat = await createCategory(user.id, "expense");
    await Budget.create({
      userId: user.id, name: "Ăn uống", amount: 1_000_000, categoryId: cat.id, period: "monthly",
      startDate: `${today().slice(0, 8)}01`, strictMode: true, isActive: true,
    });
    await addTx(auth, { walletId: usd.id, amount: 30, categoryId: cat.id, enforceBudget: true }).expect(201); // 750k
    const over = await addTx(auth, { walletId: usd.id, amount: 15, categoryId: cat.id, enforceBudget: true }); // +375k
    expect(over.status).toBe(400);
    expect(over.body.message).toContain("Vượt ngân sách");
  });

  it("chuyển tiền khác loại tiền: theo tỷ giá hoặc số tiền nhận nhập tay", async () => {
    await saveRates(RATES);
    const { user, auth } = await createUser();
    const usd = await createWallet(user.id, { balance: 100, currency: "USD" });
    const vnd = await createWallet(user.id, { balance: 0 });
    const thb = await createWallet(user.id, { balance: 0, currency: "THB" });

    const byRate = await api()
      .post("/api/wallets/transfer")
      .set(auth)
      .send({ fromWalletId: usd.id, toWalletId: vnd.id, amount: 10, transferDate: today() })
      .expect(201);
    expect(await balanceOf(usd.id)).toBe(90);
    expect(await balanceOf(vnd.id)).toBe(250_000);
    const t1 = await WalletTransfer.findByPk(byRate.body.data.transfer.id);
    expect(Number(t1.toAmount)).toBe(250_000);

    await api()
      .post("/api/wallets/transfer")
      .set(auth)
      .send({ fromWalletId: usd.id, toWalletId: vnd.id, amount: 10, toAmount: 248_000, transferDate: today() })
      .expect(201);
    expect(await balanceOf(vnd.id)).toBe(498_000);

    // chua co ty gia THB -> bat nhap so tien nhan
    const noRate = await api()
      .post("/api/wallets/transfer")
      .set(auth)
      .send({ fromWalletId: usd.id, toWalletId: thb.id, amount: 5, transferDate: today() });
    expect(noRate.status).toBe(400);
    expect(noRate.body.message).toContain("tỷ giá");
    await api()
      .post("/api/wallets/transfer")
      .set(auth)
      .send({ fromWalletId: usd.id, toWalletId: thb.id, amount: 5, toAmount: 180, transferDate: today() })
      .expect(201);
    expect(await balanceOf(thb.id)).toBe(180);
  });

  it("đổi tiền tệ chính -> quy đổi lại toàn bộ giao dịch", async () => {
    await saveRates(RATES);
    const { user, auth } = await createUser();
    const vnd = await createWallet(user.id, { balance: 1_000_000 });
    const res = await addTx(auth, { walletId: vnd.id, amount: 250_000 }).expect(201);

    const change = await api().put("/api/currencies/base").set(auth).send({ baseCurrency: "usd" }).expect(200);
    expect(change.body.data).toMatchObject({ baseCurrency: "USD", missing: 0 });
    expect(Number((await Transaction.findByPk(res.body.data.transaction.id)).baseAmount)).toBe(10);

    const wallets = await api().get("/api/wallets").set(auth).expect(200);
    expect(wallets.body.data).toMatchObject({ baseCurrency: "USD", totalBalance: 30 });

    const list = await api().get("/api/currencies").set(auth).expect(200);
    expect(list.body.data.baseCurrency).toBe("USD");
    expect(list.body.data.items.find((c) => c.code === "VND").rateToBase).toBeCloseTo(1 / 25_000, 10);
    await api().put("/api/currencies/base").set(auth).send({ baseCurrency: "XYZ" }).expect(400);
  });

  it("chặn tiền tệ không hỗ trợ và trả nợ bằng ví ngoại tệ", async () => {
    await saveRates(RATES);
    const { user, auth } = await createUser();
    await api().post("/api/wallets").set(auth).send({ name: "X", type: "cash", currency: "XYZ" }).expect(400);
    const usd = await createWallet(user.id, { balance: 100, currency: "USD" });
    const debt = await Debt.create({ userId: user.id, personName: "An", type: "owed_by_me", amount: 500_000, paidAmount: 0, status: "active", borrowedDate: today() });
    const pay = await api().post(`/api/debts/${debt.id}/pay`).set(auth).send({ amount: 100_000, walletId: usd.id, payDate: today() });
    expect(pay.status).toBe(400);
    expect(pay.body.message).toContain("ví VND");
  });

  it("job tỷ giá: lưu tỷ giá rồi quy đổi bù", async () => {
    const { user, auth } = await createUser();
    const jpy = await createWallet(user.id, { balance: 10_000, currency: "JPY" });
    await addTx(auth, { walletId: jpy.id, amount: 1_500 }).expect(201);
    const original = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ base_code: "USD", rates: RATES }) });
    try {
      const summary = await fxRatesJob();
      expect(summary.saved).toBe(3);
      expect(summary.converted).toBeGreaterThanOrEqual(1);
    } finally {
      globalThis.fetch = original;
    }
    const tx = await Transaction.findOne({ where: { walletId: jpy.id } });
    expect(Number(tx.baseAmount)).toBe(250_000); // 1500 JPY = 10 USD = 250k VND
  });

  it("admin nhập tay tỷ giá (chỉ SUPER_ADMIN)", async () => {
    const { auth: adminAuth } = await createUser({ role: "ADMIN" });
    const { auth: superAuth } = await createUser({ role: "SUPER_ADMIN" });
    await api().put("/api/admin/fx/rates").set(adminAuth).send({ rates: { VND: 26_000 } }).expect(403);
    await api().put("/api/admin/fx/rates").set(superAuth).send({ rates: { VND: 26_000 } }).expect(200);
    expect(await getConversionRate("USD", "VND")).toBe(26_000);
  });
});
