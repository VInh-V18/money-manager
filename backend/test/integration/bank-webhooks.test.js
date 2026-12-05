/**
 * Kiem thu tich hop (API + MySQL that): Webhook ngan hang — chuan hoa du lieu, Webhook ngan hang — ghi giao dich.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/bank-webhooks.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { api, createUser, createWallet, createCategory, balanceOf, today } from "../helpers/factory.js";
import { sequelize, BankEvent, Notification, Transaction, Wallet } from "../../src/models/index.js";
import { parseProviderDate, parseWebhookPayload } from "../../src/services/bankWebhookService.js";

afterAll(() => sequelize.close());

let seq = 0;
const sepay = (over = {}) => ({
  id: 900000 + ++seq,
  gateway: "Vietcombank",
  transactionDate: `${today()} 14:02:37`,
  accountNumber: "0011000000000",
  code: null,
  content: "GRAB*TRIP HCM",
  transferType: "out",
  transferAmount: 150000,
  accumulated: 9850000,
  subAccount: null,
  referenceCode: `MBVCB.${Date.now()}${seq}`,
  description: "",
  ...over,
});

const connect = async (auth, body) => {
  const res = await api().post("/api/bank-connections").set(auth).send({ provider: "sepay", name: "VCB", ...body });
  expect(res.status).toBe(201);
  return res.body.data;
};
const hook = (provider, token, body) => api().post(`/api/bank-webhooks/${provider}/${token}`).send(body);

describe("Webhook ngân hàng — chuẩn hoá dữ liệu", () => {
  it("đọc ngày giờ theo giờ Việt Nam", () => {
    expect(parseProviderDate("2026-12-05 14:02:37")).toEqual({ date: "2026-12-05", time: "14:02:37" });
    expect(parseProviderDate("2026-12-05T18:30:00Z")).toEqual({ date: "2026-12-06", time: "01:30:00" });
    expect(parseProviderDate("2026-12-05T08:15:00+07:00")).toEqual({ date: "2026-12-05", time: "08:15:00" });
    expect(parseProviderDate("05/12/2026 08:15")).toEqual({ date: "2026-12-05", time: "08:15:00" });
    expect(parseProviderDate("hôm qua")).toBeNull();
  });

  it("Casso v1 (mảng, số âm = tiền ra) và v2 (một giao dịch)", () => {
    const v1 = parseWebhookPayload("casso", {
      error: 0,
      data: [
        { id: 1, tid: "TF1", description: "Luong T11", amount: 15000000, cusum_balance: 20000000, when: "2026-12-01 09:00:00", bank_sub_acc_id: "0123456789", bankName: "VPBank" },
        { id: 2, tid: "TF2", description: "Shopee", amount: -250000, when: "2026-12-01 10:00:00", bank_sub_acc_id: "0123456789" },
      ],
    });
    expect(v1).toMatchObject([
      { externalId: "1", type: "income", amount: 15000000, accountNumber: "0123456789", reference: "TF1", balanceAfter: 20000000 },
      { externalId: "2", type: "expense", amount: 250000 },
    ]);
    const v2 = parseWebhookPayload("casso", {
      error: 0,
      data: { id: 77, reference: "FT26", description: "Highlands", amount: -45000, runningBalance: 100, transactionDateTime: "2026-12-02 07:30:00", accountNumber: "999", bankName: "MB" },
    });
    expect(v2[0]).toMatchObject({ externalId: "77", type: "expense", amount: 45000, accountNumber: "999", occurredDate: "2026-12-02" });
    expect(() => parseWebhookPayload("sepay", { ...sepay(), transferType: "x" })).toThrow();
    expect(() => parseWebhookPayload("sepay", { ...sepay(), transferAmount: 0 })).toThrow();
  });
});

describe("Webhook ngân hàng — ghi giao dịch", () => {
  it("SePay: ghi giao dịch + số dư + phân loại theo quy tắc + thông báo; gửi lại không ghi trùng", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { name: "VCB", balance: 10_000_000 });
    const diChuyen = await createCategory(user.id, "expense", { name: "Di chuyển" });
    await api().post("/api/category-rules").set(auth).send({ categoryId: diChuyen.id, pattern: "grab trip" }).expect(201);
    const { token, webhookUrl, connection } = await connect(auth, { walletId: wallet.id });
    expect(token).toMatch(/^mmw_/);
    expect(webhookUrl).toContain(`/api/bank-webhooks/sepay/${token}`);
    expect(connection.tokenHint).toBe(token.slice(-4));

    const payload = sepay();
    const res = await hook("sepay", token, payload);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, accepted: 1, imported: 1 });
    expect(await balanceOf(wallet.id)).toBe(9_850_000);
    const tx = await Transaction.findOne({ where: { userId: user.id, walletId: wallet.id } });
    expect(tx).toMatchObject({ type: "expense", categoryId: diChuyen.id, description: "GRAB*TRIP HCM", transactionDate: today(), transactionTime: "14:02:37" });
    expect(tx.metadata).toMatchObject({ source: "bank_webhook", provider: "sepay", importRef: payload.referenceCode });
    const note = await Notification.findOne({ where: { userId: user.id, type: "bank_transaction" } });
    expect(note.title).toBe("Vietcombank: −150.000đ");
    expect(note.message).toContain("Di chuyển");

    const again = await hook("sepay", token, payload).expect(200);
    expect(again.body).toMatchObject({ accepted: 1, duplicate: 1 });
    expect(await Transaction.count({ where: { userId: user.id } })).toBe(1);
    expect(await balanceOf(wallet.id)).toBe(9_850_000);

    const list = await api().get("/api/bank-connections").set(auth).expect(200);
    expect(JSON.stringify(list.body)).not.toContain(token);
    expect(list.body.data.connections[0]).toMatchObject({ eventCount: 1, lastError: null });
  });

  it("token qua header (Apikey / secure-token); token sai hoặc sai nhà cung cấp -> 401", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 0 });
    const { token } = await connect(auth, { walletId: wallet.id });
    await api().post("/api/bank-webhooks/sepay").set("Authorization", `Apikey ${token}`).send(sepay({ transferType: "in", transferAmount: 500000 })).expect(200);
    expect(await balanceOf(wallet.id)).toBe(500_000);
    await api().post("/api/bank-webhooks/sepay").set("secure-token", token).send(sepay({ transferType: "in", transferAmount: 1000 })).expect(200);
    expect(await balanceOf(wallet.id)).toBe(501_000);

    await hook("sepay", "mmw_khong-dung", sepay()).expect(401);
    await api().post("/api/bank-webhooks/sepay").send(sepay()).expect(401);
    await hook("casso", token, { error: 0, data: [] }).expect(401);
    await hook("paypal", token, {}).expect(404);
    await hook("sepay", token, { id: 1, transferType: "out" }).expect(400);
  });

  it("Casso: gắn tài khoản -> ví; tài khoản lạ bị bỏ qua rồi ghi lại sau khi gắn ví", async () => {
    const { user, auth } = await createUser();
    const main = await createWallet(user.id, { name: "VPBank", balance: 0 });
    const salary = await createWallet(user.id, { name: "Techcombank", balance: 0 });
    const { token, connection } = await connect(auth, { provider: "casso", walletId: null, accountMap: [{ accountNumber: "0123 456 789", walletId: main.id }] });
    const res = await hook("casso", token, {
      error: 0,
      data: [
        { id: 501, tid: "A1", description: "Nhan tien", amount: 300000, when: `${today()} 09:00:00`, bank_sub_acc_id: "0123456789" },
        { id: 502, tid: "A2", description: "Luong thang 11", amount: 15000000, when: `${today()} 10:00:00`, bank_sub_acc_id: "1903000000" },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ accepted: 2, imported: 1, ignored: 1 });
    expect(await balanceOf(main.id)).toBe(300_000);
    expect(await balanceOf(salary.id)).toBe(0);

    await api()
      .put(`/api/bank-connections/${connection.id}`)
      .set(auth)
      .send({ accountMap: [{ accountNumber: "0123456789", walletId: main.id }, { accountNumber: "1903000000", walletId: salary.id }] })
      .expect(200);
    const events = (await api().get(`/api/bank-connections/${connection.id}/events?status=ignored`).set(auth).expect(200)).body.data.events;
    expect(events).toHaveLength(1);
    expect(events[0].error).toContain("1903000000");
    const retried = await api().post(`/api/bank-connections/${connection.id}/events/${events[0].id}/retry`).set(auth).expect(200);
    expect(retried.body.data.status).toBe("imported");
    expect(await balanceOf(salary.id)).toBe(15_000_000);
    await api().post(`/api/bank-connections/${connection.id}/events/${events[0].id}/retry`).set(auth).expect(400);
  });

  it("giao dịch đã nhập tay (cùng ví, loại, số tiền, ngày) được liên kết, không ghi trùng", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 1_000_000 });
    const manual = await api()
      .post("/api/transactions")
      .set(auth)
      .send({ walletId: wallet.id, type: "expense", amount: 45_000, transactionDate: today(), description: "Cà phê" })
      .expect(201);
    const { token } = await connect(auth, { walletId: wallet.id });

    const first = await hook("sepay", token, sepay({ transferAmount: 45000, content: "HIGHLANDS COFFEE" })).expect(200);
    expect(first.body).toMatchObject({ matched: 1 });
    expect(await balanceOf(wallet.id)).toBe(955_000);
    const event = await BankEvent.findOne({ where: { userId: user.id } });
    expect(event.transactionId).toBe(manual.body.data.transaction.id);
    // ly thu 2 cung gia: giao dich tay da duoc lien ket -> ghi moi
    const second = await hook("sepay", token, sepay({ transferAmount: 45000, content: "HIGHLANDS COFFEE" })).expect(200);
    expect(second.body).toMatchObject({ imported: 1 });
    expect(await balanceOf(wallet.id)).toBe(910_000);
  });

  it("gửi đồng thời cùng một giao dịch chỉ ghi một lần", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 0 });
    const { token } = await connect(auth, { walletId: wallet.id, matchManual: false });
    const payload = sepay({ transferType: "in", transferAmount: 777000 });
    const results = await Promise.all(Array.from({ length: 5 }, () => hook("sepay", token, payload)));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(await Transaction.count({ where: { userId: user.id } })).toBe(1);
    expect(await balanceOf(wallet.id)).toBe(777_000);
  });

  it("ví tắt -> lỗi (lưu lại); ngân hàng gửi lại sau khi bật ví -> ghi được", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 0 });
    const { token, connection } = await connect(auth, { walletId: wallet.id });
    await Wallet.update({ isActive: false }, { where: { id: wallet.id } });
    const payload = sepay({ transferType: "in", transferAmount: 200000 });
    const res = await hook("sepay", token, payload).expect(200);
    expect(res.body).toMatchObject({ failed: 1 });
    const conn = (await api().get("/api/bank-connections").set(auth)).body.data.connections.find((c) => c.id === connection.id);
    expect(conn.lastError).toContain("đã tắt");

    await Wallet.update({ isActive: true }, { where: { id: wallet.id } });
    expect((await hook("sepay", token, payload).expect(200)).body).toMatchObject({ imported: 1 });
    expect(await balanceOf(wallet.id)).toBe(200_000);
    expect(await BankEvent.count({ where: { userId: user.id } })).toBe(1);
  });

  it("đổi token: URL cũ hết hiệu lực; tạm tắt kết nối thì không ghi; xoá kết nối giữ giao dịch", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 0 });
    const { token, connection } = await connect(auth, { walletId: wallet.id });
    await hook("sepay", token, sepay({ transferType: "in", transferAmount: 1000 })).expect(200);
    const rotated = (await api().post(`/api/bank-connections/${connection.id}/rotate-token`).set(auth).expect(200)).body.data;
    expect(rotated.token).not.toBe(token);
    await hook("sepay", token, sepay()).expect(401);

    await api().put(`/api/bank-connections/${connection.id}`).set(auth).send({ isActive: false }).expect(200);
    expect((await hook("sepay", rotated.token, sepay()).expect(200)).body.accepted).toBe(0);

    await api().delete(`/api/bank-connections/${connection.id}`).set(auth).expect(200);
    await hook("sepay", rotated.token, sepay()).expect(401);
    expect(await BankEvent.count({ where: { userId: user.id } })).toBe(0);
    expect(await Transaction.count({ where: { userId: user.id } })).toBe(1);
  });

  it("chỉ chủ kết nối quản lý được; ví đích phải là ví VND của mình", async () => {
    const a = await createUser();
    const b = await createUser();
    const walletA = await createWallet(a.user.id);
    const walletB = await createWallet(b.user.id);
    const usd = await createWallet(a.user.id, { currency: "USD" });
    const { connection } = await connect(a.auth, { walletId: walletA.id });
    await api().put(`/api/bank-connections/${connection.id}`).set(b.auth).send({ name: "x" }).expect(404);
    await api().get(`/api/bank-connections/${connection.id}/events`).set(b.auth).expect(404);
    await api().delete(`/api/bank-connections/${connection.id}`).set(b.auth).expect(404);
    await api().post("/api/bank-connections").set(a.auth).send({ provider: "sepay", name: "x", walletId: walletB.id }).expect(400);
    await api().post("/api/bank-connections").set(a.auth).send({ provider: "sepay", name: "x", walletId: usd.id }).expect(400);
    await api().post("/api/bank-connections").set(a.auth).send({ provider: "sepay", name: "x" }).expect(400);
  });
});
