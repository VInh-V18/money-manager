/**
 * Kiem thu tich hop (API + MySQL that): POST /api/wallets/transfer.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/wallet-transfer.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import {
  api,
  createUser,
  createWallet,
  balanceOf,
  historyDelta,
  parallel,
  today,
} from "../helpers/factory.js";
import { sequelize, WalletTransfer } from "../../src/models/index.js";

afterAll(() => sequelize.close());

const transfer = (auth, body) =>
  api().post("/api/wallets/transfer").set(auth).send({ transferDate: today(), ...body });

describe("POST /api/wallets/transfer", () => {
  it("chuyển tiền + phí, ghi lịch sử số dư", async () => {
    const { user, auth } = await createUser();
    const a = await createWallet(user.id, { balance: 1_000_000 });
    const b = await createWallet(user.id, { balance: 0 });

    const res = await transfer(auth, { fromWalletId: a.id, toWalletId: b.id, amount: 300_000, fee: 3_300 });
    expect(res.status).toBe(201);
    expect(await balanceOf(a.id)).toBe(696_700);
    expect(await balanceOf(b.id)).toBe(300_000);
    expect(await historyDelta(a.id)).toBe(-303_300);
    expect(await historyDelta(b.id)).toBe(300_000);
  });

  it("từ chối khi không đủ số dư", async () => {
    const { user, auth } = await createUser();
    const a = await createWallet(user.id, { balance: 100 });
    const b = await createWallet(user.id);
    const res = await transfer(auth, { fromWalletId: a.id, toWalletId: b.id, amount: 100, fee: 1 });
    expect(res.status).toBe(400);
    expect(await balanceOf(a.id)).toBe(100);
  });

  it("không cho chuyển sang ví của người khác", async () => {
    const { user, auth } = await createUser();
    const other = await createUser();
    const a = await createWallet(user.id, { balance: 500 });
    const foreign = await createWallet(other.user.id);
    const res = await transfer(auth, { fromWalletId: a.id, toWalletId: foreign.id, amount: 100 });
    expect(res.status).toBe(403);
    expect(await balanceOf(a.id)).toBe(500);
    expect(await balanceOf(foreign.id)).toBe(0);
  });

  it("không cho chuyển giữa 2 ví khác loại tiền", async () => {
    const { user, auth } = await createUser();
    const vnd = await createWallet(user.id, { balance: 500_000 });
    const usd = await createWallet(user.id, { currency: "USD" });
    const res = await transfer(auth, { fromWalletId: vnd.id, toWalletId: usd.id, amount: 100 });
    expect(res.status).toBe(400);
  });

  it("chuyển ngược chiều đồng thời A⇄B không deadlock, tổng tiền bảo toàn", async () => {
    const { user, auth } = await createUser();
    const a = await createWallet(user.id, { balance: 1_000_000 });
    const b = await createWallet(user.id, { balance: 1_000_000 });

    const N = 30;
    const results = await parallel(N, (i) =>
      i % 2 === 0
        ? transfer(auth, { fromWalletId: a.id, toWalletId: b.id, amount: 10_000, fee: 100 })
        : transfer(auth, { fromWalletId: b.id, toWalletId: a.id, amount: 7_000 })
    );

    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s >= 500)).toEqual([]);
    expect(statuses.every((s) => s === 201)).toBe(true);

    const count = await WalletTransfer.count({ where: { userId: user.id } });
    expect(count).toBe(N);

    // 15 lần A->B (10_000 + phí 100), 15 lần B->A (7_000)
    expect(await balanceOf(a.id)).toBe(1_000_000 - 15 * 10_100 + 15 * 7_000);
    expect(await balanceOf(b.id)).toBe(1_000_000 + 15 * 10_000 - 15 * 7_000);
    // Lịch sử khớp chính xác với số dư (không mất cập nhật nào)
    expect(await historyDelta(a.id)).toBe((await balanceOf(a.id)) - 1_000_000);
    expect(await historyDelta(b.id)).toBe((await balanceOf(b.id)) - 1_000_000);
  });

  it("rút cạn ví đồng thời: không bao giờ âm", async () => {
    const { user, auth } = await createUser();
    const a = await createWallet(user.id, { balance: 50_000 });
    const b = await createWallet(user.id);
    const results = await parallel(10, () =>
      transfer(auth, { fromWalletId: a.id, toWalletId: b.id, amount: 20_000 })
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    expect(results.filter((r) => r.status === 400)).toHaveLength(8);
    expect(await balanceOf(a.id)).toBe(10_000);
    expect(await balanceOf(b.id)).toBe(40_000);
  });
});
