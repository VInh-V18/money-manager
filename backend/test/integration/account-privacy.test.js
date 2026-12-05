/**
 * Kiem thu tich hop (API + MySQL that): Tai toan bo du lieu (ZIP), Xoa tai khoan.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/account-privacy.test.js
 */

import crypto from "crypto";
import JSZip from "jszip";
import { describe, it, expect, afterAll } from "vitest";
import { api, createUser, createWallet, createCategory, today } from "../helpers/factory.js";
import {
  sequelize,
  User,
  Wallet,
  Transaction,
  StoredFile,
  RefreshToken,
  WalletMember,
  CategoryRule,
  Notification,
  BankConnection,
} from "../../src/models/index.js";
import { hashPassword } from "../../src/utils/bcrypt.js";
import { signAccessToken } from "../../src/utils/jwt.js";
import { purgeScheduledAccounts } from "../../src/services/accountService.js";

afterAll(() => sequelize.close());

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const binary = (res, cb) => {
  const chunks = [];
  res.on("data", (c) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

/** Phien dang nhap that (co sid) tao `ageMs` truoc */
const sessionAuth = async (userId, ageMs = 0) => {
  const createdAt = new Date(Date.now() - ageMs);
  const row = await RefreshToken.create({ userId, token: crypto.randomBytes(24).toString("hex"), expiresAt: new Date(Date.now() + 86400_000), createdAt });
  await RefreshToken.update({ createdAt }, { where: { id: row.id }, silent: true });
  return { Authorization: `Bearer ${signAccessToken({ id: userId, sid: row.id })}` };
};

describe("Tải toàn bộ dữ liệu (ZIP)", () => {
  it("gồm backup khôi phục được, dữ liệu khác, CSV có BOM, ảnh hoá đơn; không lộ bí mật", async () => {
    const { user, auth } = await createUser({ hashedPassword: await hashPassword("Secret#123") });
    const wallet = await createWallet(user.id, { name: "Ví chính", balance: 1_000_000 });
    const cat = await createCategory(user.id, "expense", { name: "Ăn uống" });
    const upload = await api().post("/api/transactions/receipt").set(auth).attach("receipt", PNG, { filename: "bill.png", contentType: "image/png" });
    const receiptUrl = upload.body.data.receiptUrl;
    expect(receiptUrl).toMatch(/^\/api\/files\//);
    await api()
      .post("/api/transactions")
      .set(auth)
      .send({ walletId: wallet.id, type: "expense", amount: 55_000, transactionDate: today(), description: "Bún chả, \"ngon\"", categoryId: cat.id, receiptUrl })
      .expect(201);
    await api().post("/api/category-rules").set(auth).send({ categoryId: cat.id, pattern: "bún" }).expect(201);
    await api().post("/api/bank-connections").set(auth).send({ provider: "sepay", name: "VCB", walletId: wallet.id }).expect(201);

    const res = await api().get("/api/account/export").set(auth).buffer(true).parse(binary).expect(200);
    expect(res.headers["content-type"]).toContain("application/zip");
    expect(res.headers["content-disposition"]).toMatch(/money-manager-du-lieu-\d{4}-\d{2}-\d{2}\.zip/);
    const zip = await JSZip.loadAsync(res.body);
    const names = Object.keys(zip.files);
    expect(names).toEqual(expect.arrayContaining(["backup.json", "du-lieu-khac.json", "giao-dich.csv", "DOC-TRUOC.txt"]));

    const backup = JSON.parse(await zip.file("backup.json").async("string"));
    expect(backup).toMatchObject({ app: "money-manager", version: 1 });
    expect(backup.data.transactions).toHaveLength(1);
    const extra = JSON.parse(await zip.file("du-lieu-khac.json").async("string"));
    // quy tac tu dat + quy tac tu hoc tu lan chon danh muc khi tao giao dich
    expect(extra.categoryRules.map((r) => r.source).sort()).toEqual(["learned", "user"]);
    expect(extra.bankConnections[0].tokenHash).toBeUndefined();
    const csv = await zip.file("giao-dich.csv").async("string");
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('"Bún chả, ""ngon"""');
    expect(names.some((n) => n.startsWith("tep/receipt/") && n.endsWith(".png"))).toBe(true);

    const everything = (await Promise.all(names.filter((n) => n.endsWith(".json")).map((n) => zip.file(n).async("string")))).join("\n");
    expect(everything).not.toContain("hashedPassword");
    expect(everything).not.toContain("twoFactorSecret");
    expect(everything).not.toContain("tokenHash");
    expect(everything).not.toMatch(/"token":/);
  });
});

describe("Xoá tài khoản", () => {
  it("cần mật khẩu đúng hoặc vừa đăng nhập lại; hẹn xoá sau 7 ngày; huỷ được", async () => {
    const { user, auth } = await createUser({ hashedPassword: await hashPassword("Secret#123") });
    await api().post("/api/account/deletion").set(auth).send({ confirm: "XOA" }).expect(403);
    await api().post("/api/account/deletion").set(auth).send({ confirm: "XOA", password: "sai" }).expect(400);
    await api().post("/api/account/deletion").set(auth).send({ confirm: "khong", password: "Secret#123" }).expect(400);
    const stale = await sessionAuth(user.id, 30 * 60 * 1000);
    await api().post("/api/account/deletion").set(stale).send({ confirm: "XOA" }).expect(403);

    const res = await api().post("/api/account/deletion").set(auth).send({ confirm: "xoa", password: "Secret#123" }).expect(200);
    const scheduledAt = new Date(res.body.data.scheduledAt).getTime();
    expect(scheduledAt - Date.now()).toBeGreaterThan(6.9 * 86400_000);
    expect(await Notification.count({ where: { userId: user.id, title: "Tài khoản sẽ bị xoá" } })).toBe(1);
    // van dang nhap / dung app binh thuong trong thoi gian cho, /me co ngay xoa de hien canh bao
    const me = await api().get("/api/auth/me").set(auth).expect(200);
    expect(JSON.stringify(me.body)).toContain("deletionScheduledAt");

    await api().delete("/api/account/deletion").set(auth).expect(200);
    expect((await User.findByPk(user.id)).deletionScheduledAt).toBeNull();
  });

  it("tài khoản Google (không có mật khẩu dùng được): vừa đăng nhập lại < 10 phút là đủ", async () => {
    const { user } = await createUser();
    const fresh = await sessionAuth(user.id, 60 * 1000);
    await api().post("/api/account/deletion").set(fresh).send({ confirm: "XOA" }).expect(200);
    expect((await User.findByPk(user.id)).deletionScheduledAt).not.toBeNull();
  });

  it("job xoá vĩnh viễn mọi dữ liệu khi hết hạn; giao dịch ghi hộ trong ví chung của người khác được giữ", async () => {
    const owner = await createUser();
    const leaving = await createUser({ hashedPassword: await hashPassword("Secret#123") });
    const shared = await createWallet(owner.user.id, { name: "Ví chung", balance: 1_000_000 });
    const mine = await createWallet(leaving.user.id, { balance: 500_000 });
    const cat = await createCategory(leaving.user.id, "expense");
    const invite = await api().post(`/api/wallets/${shared.id}/members`).set(owner.auth).send({ email: leaving.user.email, role: "editor" }).expect(201);
    await api().post(`/api/wallets/shared/invitations/${invite.body.data.member.id}/accept`).set(leaving.auth).expect(200);
    const sharedTx = await api()
      .post("/api/transactions")
      .set(leaving.auth)
      .send({ walletId: shared.id, type: "expense", amount: 20_000, transactionDate: today(), description: "Đi chợ" })
      .expect(201);
    await api().post("/api/transactions").set(leaving.auth).send({ walletId: mine.id, type: "expense", amount: 10_000, transactionDate: today(), categoryId: cat.id, description: "Gửi xe" }).expect(201);
    await api().post("/api/category-rules").set(leaving.auth).send({ categoryId: cat.id, pattern: "gửi xe" }).expect(201);
    await api().post("/api/bank-connections").set(leaving.auth).send({ provider: "casso", name: "TCB", walletId: mine.id }).expect(201);
    await StoredFile.create({ id: crypto.randomUUID(), userId: leaving.user.id, kind: "receipt", mimeType: "image/png", size: PNG.length, data: PNG });

    await api().post("/api/account/deletion").set(leaving.auth).send({ confirm: "XOA", password: "Secret#123" }).expect(200);
    // chua den han -> job khong dung toi
    await purgeScheduledAccounts();
    expect(await User.count({ where: { id: leaving.user.id } })).toBe(1);

    await User.update({ deletionScheduledAt: new Date(Date.now() - 1000) }, { where: { id: leaving.user.id } });
    const result = await purgeScheduledAccounts();
    expect(result.purged).toBeGreaterThanOrEqual(1);
    const id = leaving.user.id;
    expect(await User.count({ where: { id } })).toBe(0);
    expect(await Wallet.count({ where: { userId: id }, paranoid: false })).toBe(0);
    expect(await Transaction.count({ where: { userId: id }, paranoid: false })).toBe(0);
    expect(await CategoryRule.count({ where: { userId: id } })).toBe(0);
    expect(await BankConnection.count({ where: { userId: id } })).toBe(0);
    expect(await StoredFile.count({ where: { userId: id } })).toBe(0);
    expect(await WalletMember.count({ where: { userId: id } })).toBe(0);

    const kept = await Transaction.findByPk(sharedTx.body.data.transaction.id);
    expect(kept).not.toBeNull();
    expect(kept.userId).toBe(owner.user.id);
    expect(kept.createdByUserId).toBeNull();
    // token cu khong dung duoc nua
    await api().get("/api/auth/me").set(leaving.auth).expect(401);
  });
});
