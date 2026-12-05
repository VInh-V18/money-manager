/**
 * Kiem thu tich hop (API + MySQL that): Doi soat so du vi.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/reconcile.test.js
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
  today,
} from "../helpers/factory.js";
import { sequelize, WalletReconciliation, WalletBalanceHistory, Wallet } from "../../src/models/index.js";

afterAll(() => sequelize.close());

const reconcile = (auth, walletId, body) => api().post(`/api/wallets/${walletId}/reconcile`).set(auth).send(body);

describe("Đối soát số dư ví", () => {
  it("chế độ điều chỉnh: sửa số dư, ghi lịch sử, KHÔNG tạo giao dịch (báo cáo thu chi không đổi)", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 100_000, initialBalance: 100_000 });

    const res = await reconcile(auth, w.id, { actualBalance: 85_000, note: "Đếm tiền mặt" }).expect(200);
    expect(res.body.data.reconciliation.mode).toBe("adjust");
    expect(Number(res.body.data.reconciliation.difference)).toBe(-15_000);
    expect(await balanceOf(w.id)).toBe(85_000);
    expect(await countTransactions({ userId: user.id })).toBe(0);
    const history = await WalletBalanceHistory.findOne({ where: { walletId: w.id, reason: "reconcile" } });
    expect(Number(history.amountChanged)).toBe(-15_000);
    expect((await Wallet.findByPk(w.id)).lastReconciledAt).toBe(today());

    const list = await api().get(`/api/wallets/${w.id}/reconciliations`).set(auth).expect(200);
    expect(list.body.data.items).toHaveLength(1);
  });

  it("chế độ giao dịch: chênh lệch thành khoản thu/chi có danh mục, tính vào báo cáo", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 100_000 });
    const expenseCat = await createCategory(user.id, "expense");
    const incomeCat = await createCategory(user.id, "income");

    // so du thuc te cao hon -> khoan thu; chon danh muc chi -> sai loai
    await reconcile(auth, w.id, { actualBalance: 120_000, mode: "transaction", categoryId: expenseCat.id }).expect(400);
    expect(await balanceOf(w.id)).toBe(100_000);

    const res = await reconcile(auth, w.id, { actualBalance: 120_000, mode: "transaction", categoryId: incomeCat.id }).expect(200);
    expect(res.body.data.transaction).toMatchObject({ type: "income", categoryId: incomeCat.id });
    expect(Number(res.body.data.transaction.amount)).toBe(20_000);
    expect(await balanceOf(w.id)).toBe(120_000);
    const rec = await WalletReconciliation.findByPk(res.body.data.reconciliation.id);
    expect(rec.transactionId).toBe(res.body.data.transaction.id);

    // quen ghi khoan chi -> giao dich chi, duoc phep du vi xuong am (so du thuc te la su that)
    const res2 = await reconcile(auth, w.id, { actualBalance: -5_000, mode: "transaction" }).expect(200);
    expect(res2.body.data.transaction.type).toBe("expense");
    expect(Number(res2.body.data.transaction.amount)).toBe(125_000);
    expect(await balanceOf(w.id)).toBe(-5_000);
  });

  it("số dư đã khớp: chỉ ghi nhận lần đối soát", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 50_000 });
    const res = await reconcile(auth, w.id, { actualBalance: 50_000, mode: "transaction" }).expect(200);
    expect(res.body.data.reconciliation.mode).toBe("matched");
    expect(res.body.data.transaction).toBeNull();
    expect(await WalletBalanceHistory.count({ where: { walletId: w.id } })).toBe(0);
  });

  it("chặn ví đã tắt, ví người khác và dữ liệu sai", async () => {
    const { user, auth } = await createUser();
    const other = await createUser();
    const off = await createWallet(user.id, { balance: 10_000, isActive: false });
    const theirs = await createWallet(other.user.id, { balance: 10_000 });
    await reconcile(auth, off.id, { actualBalance: 0 }).expect(400);
    await reconcile(auth, theirs.id, { actualBalance: 0 }).expect(403);
    await reconcile(auth, theirs.id, { actualBalance: 0 }).expect(403);
    await api().get(`/api/wallets/${theirs.id}/reconciliations`).set(auth).expect(404);
    const mine = await createWallet(user.id);
    await reconcile(auth, mine.id, { actualBalance: 1.005 }).expect(400);
    await reconcile(auth, mine.id, { actualBalance: 10, mode: "foo" }).expect(400);
  });

  it("đồng thời với giao dịch chi: số dư cuối khớp tổng lịch sử", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 100_000 });
    const [r1, r2] = await Promise.all([
      reconcile(auth, w.id, { actualBalance: 60_000 }),
      api()
        .post("/api/transactions")
        .set(auth)
        .send({ walletId: w.id, type: "expense", amount: 10_000, transactionDate: today() }),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(201);
    const balance = await balanceOf(w.id);
    expect([50_000, 60_000]).toContain(balance);
    expect(100_000 + (await historyDelta(w.id))).toBe(balance);
  });
});
