/**
 * Kiem thu tich hop (API + MySQL that): Vi: tien te, xoa, tat hoat dong, Ngay khong ton tai bi chan o validation, CSV import/export, Bao cao & tien ich ngay.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/second-pass.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import {
  api,
  createUser,
  createWallet,
  createCategory,
  balanceOf,
  countTransactions,
  today,
} from "../helpers/factory.js";
import {
  sequelize,
  FixedExpense,
  ExpenseTemplate,
  FinancialGoal,
  Notification,
  Transaction,
  Wallet,
  ExchangeRate,
} from "../../src/models/index.js";
import { invalidateRateCache } from "../../src/services/currencyService.js";
import { generateDueFixedExpenses } from "../../src/services/fixedExpenseService.js";
import {
  parseAmount,
  parseCsvDate,
  parseCsvRecords,
  csvEscape,
} from "../../src/services/exportService.js";
import { summarizeBalancesConverted } from "../../src/services/currencyService.js";
import { daysBetween } from "../../src/utils/date.js";

afterAll(() => sequelize.close());

const csvUpload = (auth, text) =>
  api()
    .post("/api/reports/import/transactions-csv")
    .set(auth)
    .attach("csv", Buffer.from(text, "utf8"), { filename: "gd.csv", contentType: "text/csv" });

describe("Ví: tiền tệ, xóa, tắt hoạt động", () => {
  it("không cho đổi loại tiền khi ví đã có giao dịch; ví trống thì được", async () => {
    const { user, auth } = await createUser();
    const used = await createWallet(user.id, { balance: 100_000 });
    const empty = await createWallet(user.id);
    await api()
      .post("/api/transactions")
      .set(auth)
      .send({ walletId: used.id, type: "expense", amount: 10_000, transactionDate: today() })
      .expect(201);

    const blocked = await api().put(`/api/wallets/${used.id}`).set(auth).send({ currency: "USD" });
    expect(blocked.status).toBe(400);
    expect((await Wallet.findByPk(used.id)).currency).toBe("VND");

    // doi ten van duoc, gui lai dung currency cu cung khong bi chan
    await api().put(`/api/wallets/${used.id}`).set(auth).send({ name: "Ví chính", currency: "vnd" }).expect(200);

    await api().put(`/api/wallets/${empty.id}`).set(auth).send({ currency: "usd" }).expect(200);
    expect((await Wallet.findByPk(empty.id)).currency).toBe("USD");
  });

  it("mã tiền tệ phải là 3 chữ cái", async () => {
    const { auth } = await createUser();
    const res = await api().post("/api/wallets").set(auth).send({ name: "X", type: "cash", currency: "VNDD1" });
    expect(res.status).toBe(400);
  });

  it("tổng số dư không cộng lẫn ngoại tệ, có tách theo từng loại tiền", async () => {
    // chua co ty gia -> vi ngoai te khong duoc cong vao tong (khong quy doi sai)
    await ExchangeRate.destroy({ where: {} });
    invalidateRateCache();
    const { user, auth } = await createUser();
    await createWallet(user.id, { balance: 1_000_000 });
    await createWallet(user.id, { balance: 500_000 });
    await createWallet(user.id, { balance: 100, currency: "USD" });
    await createWallet(user.id, { balance: 9_999, isActive: false });
    await createWallet(user.id, { balance: 7_777, excludeFromTotal: true });

    const res = await api().get("/api/wallets").set(auth).expect(200);
    expect(res.body.data.totalBalance).toBe(1_500_000);
    expect(res.body.data.balancesByCurrency).toEqual({ VND: 1_500_000, USD: 100 });

    const overview = await api().get("/api/reports/overview").set(auth).expect(200);
    expect(overview.body.data.totalBalance).toBe(1_500_000);
    expect(overview.body.data.balancesByCurrency.USD).toBe(100);
  });

  it("summarizeBalancesConverted chịu được dữ liệu raw (isActive = 0/1) và cộng bằng cent", () => {
    const r = summarizeBalancesConverted([
      { balance: "0.1", currency: "VND", isActive: 1 },
      { balance: "0.2", currency: "VND", isActive: 1 },
      { balance: "50", currency: "VND", isActive: 0 },
    ], { baseCurrency: "VND", rates: new Map([["VND", 1]]) });
    expect(r.totalBalance).toBe(0.3);
  });

  it("không ghi giao dịch mới vào ví đã tắt (kể cả chuyển GD sang ví đó)", async () => {
    const { user, auth } = await createUser();
    const off = await createWallet(user.id, { balance: 100_000, isActive: false });
    const on = await createWallet(user.id, { balance: 100_000 });

    const res = await api()
      .post("/api/transactions")
      .set(auth)
      .send({ walletId: off.id, type: "expense", amount: 1_000, transactionDate: today() });
    expect(res.status).toBe(400);
    expect(await balanceOf(off.id)).toBe(100_000);

    const tx = await api()
      .post("/api/transactions")
      .set(auth)
      .send({ walletId: on.id, type: "expense", amount: 1_000, transactionDate: today() })
      .expect(201);
    const move = await api()
      .put(`/api/transactions/${tx.body.data.transaction.id}`)
      .set(auth)
      .send({ walletId: off.id });
    expect(move.status).toBe(400);
    expect(await balanceOf(on.id)).toBe(99_000);
  });

  it("chặn xóa ví còn khoản chi cố định đang chạy; xóa được thì gỡ liên kết mẫu/mục tiêu", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id);
    const fe = await FixedExpense.create({
      userId: user.id, walletId: w.id, name: "Internet", amount: 200_000,
      frequency: "monthly", startDate: today(), nextDueDate: today(), autoDeduct: true,
    });
    const tpl = await ExpenseTemplate.create({ userId: user.id, walletId: w.id, name: "Cà phê", type: "expense", defaultAmount: 30_000 });
    const goal = await FinancialGoal.create({ userId: user.id, walletId: w.id, name: "Laptop", targetAmount: 1_000_000, startDate: today() });

    const blocked = await api().delete(`/api/wallets/${w.id}`).set(auth);
    expect(blocked.status).toBe(400);

    await fe.update({ isActive: false });
    await api().delete(`/api/wallets/${w.id}`).set(auth).expect(200);
    expect((await ExpenseTemplate.findByPk(tpl.id)).walletId).toBeNull();
    expect((await FinancialGoal.findByPk(goal.id)).walletId).toBeNull();
  });

  it("chặn xóa ví đã có lịch sử chuyển tiền", async () => {
    const { user, auth } = await createUser();
    const a = await createWallet(user.id, { balance: 100_000 });
    const b = await createWallet(user.id);
    await api()
      .post("/api/wallets/transfer")
      .set(auth)
      .send({ fromWalletId: a.id, toWalletId: b.id, amount: 50_000, transferDate: today() })
      .expect(201);
    expect((await api().delete(`/api/wallets/${b.id}`).set(auth)).status).toBe(400);
  });

  it("cron chi cố định: ví đã tắt -> không trừ tiền, gửi nhắc đổi ví", async () => {
    const { user } = await createUser();
    const w = await createWallet(user.id, { balance: 1_000_000, isActive: false });
    const fe = await FixedExpense.create({
      userId: user.id, walletId: w.id, name: "Điện", amount: 300_000,
      frequency: "monthly", startDate: today(), nextDueDate: today(), autoDeduct: true,
    });
    await generateDueFixedExpenses(user.id);
    expect(await countTransactions({ fixedExpenseId: fe.id })).toBe(0);
    expect(await balanceOf(w.id)).toBe(1_000_000);
    await fe.reload();
    expect(fe.nextDueDate > today()).toBe(true);
    expect(await Notification.count({ where: { userId: user.id, type: "fixed_expense_due" } })).toBe(1);
  });
});

describe("Ngày không tồn tại bị chặn ở validation", () => {
  it.each(["2026-02-30", "2026-13-01", "2025-02-29"])("transactionDate %s -> 400", async (bad) => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 100_000 });
    const res = await api()
      .post("/api/transactions")
      .set(auth)
      .send({ walletId: w.id, type: "expense", amount: 1_000, transactionDate: bad });
    expect(res.status).toBe(400);
  });

  it("ngày nhuận hợp lệ vẫn qua; các form khác (mục tiêu, chuyển tiền) cũng chặn", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 100_000 });
    await api()
      .post("/api/transactions")
      .set(auth)
      .send({ walletId: w.id, type: "income", amount: 1_000, transactionDate: "2024-02-29" })
      .expect(201);
    const goal = await api()
      .post("/api/goals")
      .set(auth)
      .send({ name: "X", targetAmount: 1000, startDate: "2026-04-31" });
    expect(goal.status).toBe(400);
  });

  it("AI spending-total kiểm tra khoảng ngày", async () => {
    const { auth } = await createUser();
    expect((await api().get("/api/ai/spending-total?fromDate=abc").set(auth)).status).toBe(400);
    expect(
      (await api().get("/api/ai/spending-total?fromDate=2026-05-10&toDate=2026-05-01").set(auth)).status
    ).toBe(400);
    await api().get("/api/ai/spending-total?fromDate=2026-05-01&toDate=2026-05-31").set(auth).expect(200);
  });
});

describe("CSV import/export", () => {
  it("parseAmount hiểu nhiều định dạng tiền Việt", () => {
    expect(parseAmount("1500000")).toBe(1_500_000);
    expect(parseAmount("1.500.000")).toBe(1_500_000);
    expect(parseAmount("1,500,000")).toBe(1_500_000);
    expect(parseAmount("1.500.000 đ")).toBe(1_500_000);
    expect(parseAmount("50.000₫")).toBe(50_000);
    expect(parseAmount("1.500")).toBe(1_500);
    expect(parseAmount("1,234.56")).toBe(1234.56);
    expect(parseAmount("1.234,56")).toBe(1234.56);
    expect(parseAmount("12.5")).toBe(12.5);
    expect(parseAmount("150k")).toBe(150_000);
    expect(parseAmount("1.5tr")).toBe(1_500_000);
    expect(parseAmount("2 triệu")).toBe(2_000_000);
    expect(parseAmount("-45000")).toBe(45_000);
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("1.50.0")).toBeNull();
    expect(parseAmount("0")).toBeNull();
  });

  it("parseCsvDate nhận YYYY-MM-DD và dd/mm/yyyy, loại ngày sai", () => {
    expect(parseCsvDate("2026-12-04")).toBe("2026-12-04");
    expect(parseCsvDate("2026-12-04 08:30:00")).toBe("2026-12-04");
    expect(parseCsvDate("04/12/2026")).toBe("2026-12-04");
    expect(parseCsvDate("4-1-2026")).toBe("2026-01-04");
    expect(parseCsvDate("31/02/2026")).toBeNull();
    expect(parseCsvDate("hôm qua")).toBeNull();
  });

  it("parser giữ nguyên ô nhiều dòng và hỗ trợ dấu ;", () => {
    const recs = parseCsvRecords('a,b\r\n1,"dòng 1\ndòng 2"\r\n2,"có ""ngoặc"""\n');
    expect(recs).toHaveLength(3);
    expect(recs[1].cells).toEqual(["1", "dòng 1\ndòng 2"]);
    expect(recs[2].cells).toEqual(["2", 'có "ngoặc"']);
    expect(recs[2].line).toBe(4);
    expect(parseCsvRecords("a;b\n1;2")[1].cells).toEqual(["1", "2"]);
  });

  it("export -> import lại: giữ nguyên mô tả có công thức và không nhân đôi giao dịch", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { name: "Tiền mặt", balance: 1_000_000 });
    await Transaction.destroy({ where: { userId: user.id }, force: true });

    const text = [
      "transactionDate,type,amount,wallet,description,note",
      `${today()},chi,"45.000",Tiền mặt,${csvEscape("=SUM(A1)")},"ghi chú\nhai dòng"`,
      `${today()},chi,"45.000",Tiền mặt,${csvEscape("=SUM(A1)")},"ghi chú\nhai dòng"`,
      "31/02/2026,chi,1000,Tiền mặt,ngày sai,",
    ].join("\r\n");

    const first = await csvUpload(auth, text).expect(200);
    expect(first.body.data.imported).toBe(2); // 2 dong giong nhau trong 1 file van vao du
    expect(first.body.data.failed).toBe(1);
    // header = dong 1, moi dong du lieu co o ghi chu 2 dong -> dong ngay sai nam o dong vat ly 6
    expect(first.body.data.errors[0].line).toBe(6);

    const txs = await Transaction.findAll({ where: { userId: user.id } });
    expect(txs.map((t) => t.description)).toEqual(["=SUM(A1)", "=SUM(A1)"]);
    expect(txs[0].note).toBe("ghi chú\nhai dòng");
    expect(await balanceOf(w.id)).toBe(910_000);

    const again = await csvUpload(auth, text).expect(200);
    expect(again.body.data.imported).toBe(0);
    expect(again.body.data.skipped).toBe(2);
    expect(await balanceOf(w.id)).toBe(910_000);
  });
});

describe("Báo cáo & tiện ích ngày", () => {
  it("dự báo tháng dùng đúng số ngày lịch", async () => {
    const { auth } = await createUser();
    const res = await api().get("/api/reports/forecast").set(auth).expect(200);
    const now = new Date();
    const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    expect(res.body.data.daysPassed).toBe(now.getDate());
    expect(res.body.data.daysPassed + res.body.data.daysLeft).toBe(dim);
  });

  it("PDF xuất được với font tiếng Việt nhúng", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 1_000_000 });
    await api()
      .post("/api/transactions")
      .set(auth)
      .send({ walletId: w.id, type: "expense", amount: 25_000, transactionDate: today(), description: "Phở bò Hà Nội" })
      .expect(201);
    const res = await api()
      .get("/api/reports/export/pdf")
      .set(auth)
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on("data", (c) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const pdf = res.body.toString("latin1");
    expect(pdf.startsWith("%PDF")).toBe(true);
    expect(pdf).toContain("DejaVuSans");
    expect(pdf).not.toContain("/Helvetica");
  });

  it("lọc giao dịch theo danh mục cha lấy cả danh mục con", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 1_000_000 });
    const parent = await createCategory(user.id, "expense");
    const child = await createCategory(user.id, "expense", { parentId: parent.id });
    for (const categoryId of [parent.id, child.id]) {
      await api()
        .post("/api/transactions")
        .set(auth)
        .send({ walletId: w.id, categoryId, type: "expense", amount: 1_000, transactionDate: today() })
        .expect(201);
    }
    const res = await api().get(`/api/transactions?categoryId=${parent.id}`).set(auth).expect(200);
    const items = res.body.data.items ?? res.body.data.transactions;
    expect(items).toHaveLength(2);
    const onlyChild = await api().get(`/api/transactions?categoryId=${child.id}`).set(auth).expect(200);
    expect((onlyChild.body.data.items ?? onlyChild.body.data.transactions)).toHaveLength(1);
  });

  it("daysBetween đếm theo ngày lịch", () => {
    expect(daysBetween("2026-12-01", "2026-12-31")).toBe(30);
    expect(daysBetween("2026-03-28", "2026-04-02")).toBe(5);
    expect(daysBetween("2026-12-10", "2026-12-01")).toBe(-9);
    expect(daysBetween("x", "2026-12-01")).toBeNull();
  });
});
