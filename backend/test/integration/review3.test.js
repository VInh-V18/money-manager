/**
 * Kiem thu tich hop (API + MySQL that): Ra soat 3 — idempotency key trong so chung, Ra soat 3 — chuyen tien khac loai tien, Ra soat 3 — nhap sao ke .xlsx bat thuong, Ra soat 3 — cache bao cao khong phinh bo nho.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/review3.test.js
 */

import JSZip from "jszip";
import { describe, it, expect, afterAll, beforeEach } from "vitest";
import { api, createUser, createWallet, today } from "../helpers/factory.js";
import { sequelize, ExchangeRate } from "../../src/models/index.js";
import { saveRates, invalidateRateCache } from "../../src/services/currencyService.js";
import { cachedReport, localCacheStats, LOCAL_MAX_BYTES, resetReportCacheForTesting } from "../../src/services/reportCache.js";

afterAll(() => sequelize.close());

const share = async (owner, member, walletId, role = "editor") => {
  const invite = await api().post(`/api/wallets/${walletId}/members`).set(owner.auth).send({ email: member.user.email, role }).expect(201);
  await api().post(`/api/wallets/shared/invitations/${invite.body.data.member.id}/accept`).set(member.auth).expect(200);
};

describe("Rà soát 3 — idempotency key trong sổ chung", () => {
  it("thành viên dùng lại key của chủ ví không đọc được giao dịch ở ví riêng của chủ (409)", async () => {
    const owner = await createUser();
    const member = await createUser();
    const privateWallet = await createWallet(owner.user.id, { name: "Ví riêng", balance: 5_000_000 });
    const shared = await createWallet(owner.user.id, { name: "Ví chung", balance: 1_000_000 });
    await share(owner, member, shared.id);
    const key = `owner-key-${Date.now()}`;
    const body = { type: "expense", amount: 123_000, transactionDate: today(), description: "Chi riêng tư" };

    const mine = await api().post("/api/transactions").set(owner.auth).set("Idempotency-Key", key).send({ ...body, walletId: privateWallet.id });
    expect(mine.status).toBe(201);

    const stolen = await api().post("/api/transactions").set(member.auth).set("Idempotency-Key", key).send({ ...body, walletId: shared.id });
    expect(stolen.status).toBe(409);
    expect(JSON.stringify(stolen.body)).not.toContain("Chi riêng tư");

    // gui lai dung request cua minh (offline sync) van tra ve giao dich cu
    const memberKey = `member-key-${Date.now()}`;
    const first = await api().post("/api/transactions").set(member.auth).set("Idempotency-Key", memberKey).send({ ...body, walletId: shared.id, description: "Đi chợ" });
    const replay = await api().post("/api/transactions").set(member.auth).set("Idempotency-Key", memberKey).send({ ...body, walletId: shared.id, description: "Đi chợ" });
    expect(first.status).toBe(201);
    expect(replay.status).toBe(200);
    expect(replay.body.data.transaction.id).toBe(first.body.data.transaction.id);
    // chu vi dung key cua thanh vien -> cung khong duoc
    const ownerReuse = await api().post("/api/transactions").set(owner.auth).set("Idempotency-Key", memberKey).send({ ...body, walletId: shared.id });
    expect(ownerReuse.status).toBe(409);
  });
});

describe("Rà soát 3 — chuyển tiền khác loại tiền", () => {
  beforeEach(async () => {
    await ExchangeRate.destroy({ where: {} });
    invalidateRateCache();
  });

  it("số tiền nhận làm tròn theo đơn vị nhỏ nhất của tiền đích (VND không có số lẻ)", async () => {
    await saveRates({ USD: 1, VND: 25431.37 }, { date: today() });
    const { user, auth } = await createUser();
    const usd = await createWallet(user.id, { name: "USD", currency: "USD", balance: 100 });
    const vnd = await createWallet(user.id, { name: "VND", currency: "VND", balance: 0 });
    const res = await api()
      .post("/api/wallets/transfer")
      .set(auth)
      .send({ fromWalletId: usd.id, toWalletId: vnd.id, amount: 12.34, transferDate: today() });
    expect(res.status).toBe(201);
    const t = res.body.data.transfer;
    // 12.34 * 25431.37 = 313823.1058 -> 313823 (khong con 0.11 dong)
    expect(Number(t.toAmount)).toBe(313823);
    expect(Number(t.exchangeRate)).toBeCloseTo(313823 / 12.34, 6);
    const wallets = await api().get("/api/wallets").set(auth);
    const list = wallets.body.data.wallets ?? wallets.body.data.items;
    expect(Number(list.find((w) => w.id === vnd.id).balance)).toBe(313823);
  });
});

describe("Rà soát 3 — nhập sao kê .xlsx bất thường", () => {
  it("chặn zip bomb trước khi giải nén", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id);
    const zip = new JSZip();
    zip.file("[Content_Types].xml", "<Types/>");
    zip.file("xl/worksheets/sheet1.xml", "0".repeat(48 * 1024 * 1024));
    const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    expect(buffer.length).toBeLessThan(1024 * 1024);
    const res = await api()
      .post("/api/imports/statement/preview")
      .set(auth)
      .field("walletId", String(wallet.id))
      .attach("file", buffer, { filename: "sao-ke.xlsx" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/quá lớn sau khi giải nén/);
  });
});

describe("Rà soát 3 — cache báo cáo không phình bộ nhớ", () => {
  it("giữ tổng dung lượng dưới giới hạn, bỏ mục cũ nhất trước", async () => {
    resetReportCacheForTesting();
    const big = "x".repeat(2 * 1024 * 1024); // 2MB moi bao cao
    for (let i = 0; i < 20; i += 1) {
      await cachedReport(1, "big", { i }, async () => ({ big }));
    }
    const stats = localCacheStats();
    expect(stats.bytes).toBeLessThanOrEqual(LOCAL_MAX_BYTES);
    expect(stats.entries).toBeGreaterThan(0);
    expect(stats.entries).toBeLessThan(20);
  });
});
