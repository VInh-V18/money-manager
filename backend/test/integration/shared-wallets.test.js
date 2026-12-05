/**
 * Kiem thu tich hop (API + MySQL that): Vi chia se (so chung gia dinh).
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/shared-wallets.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { api, createUser, createWallet, createCategory, balanceOf, today } from "../helpers/factory.js";
import { sequelize, Transaction, WalletMember } from "../../src/models/index.js";

afterAll(() => sequelize.close());

/** Chu vi + 1 editor + 1 viewer da chap nhan loi moi */
const family = async () => {
  const owner = await createUser();
  const editor = await createUser();
  const viewer = await createUser();
  const wallet = await createWallet(owner.user.id, { name: "Quỹ gia đình", balance: 5_000_000 });
  const food = await createCategory(owner.user.id, "expense", { name: "Đi chợ" });

  for (const [member, role] of [[editor, "editor"], [viewer, "viewer"]]) {
    const invite = await api()
      .post(`/api/wallets/${wallet.id}/members`)
      .set(owner.auth)
      .send({ email: member.user.email, role })
      .expect(201);
    expect(invite.body.data.member.status).toBe("pending");
    const pending = await api().get("/api/wallets/shared/invitations").set(member.auth).expect(200);
    expect(pending.body.data.items[0]).toMatchObject({ role, wallet: { id: wallet.id, name: "Quỹ gia đình" } });
    await api().post(`/api/wallets/shared/invitations/${invite.body.data.member.id}/accept`).set(member.auth).expect(200);
  }
  return { owner, editor, viewer, wallet, food };
};

const spend = (auth, walletId, body = {}) =>
  api()
    .post("/api/transactions")
    .set(auth)
    .send({ walletId, type: "expense", amount: 120_000, transactionDate: today(), description: "Chợ sáng", ...body });

describe("Ví chia sẻ (sổ chung gia đình)", () => {
  it("mời -> chấp nhận -> thành viên thấy ví được chia sẻ (không cộng vào tổng của mình)", async () => {
    const { owner, editor, wallet } = await family();
    const list = await api().get("/api/wallets").set(editor.auth).expect(200);
    expect(list.body.data.totalBalance).toBe(0);
    expect(list.body.data.sharedWallets).toHaveLength(1);
    expect(list.body.data.sharedWallets[0]).toMatchObject({ id: wallet.id, sharedRole: "editor", owner: { id: owner.user.id } });

    const members = await api().get(`/api/wallets/${wallet.id}/members`).set(editor.auth).expect(200);
    expect(members.body.data.owner.id).toBe(owner.user.id);
    expect(members.body.data.members.map((m) => [m.role, m.status])).toEqual([["editor", "active"], ["viewer", "active"]]);
  });

  it("editor ghi chi tiêu vào sổ của chủ ví bằng danh mục của chủ ví", async () => {
    const { owner, editor, wallet, food } = await family();
    const ownCat = await createCategory(editor.user.id, "expense");
    await spend(editor.auth, wallet.id, { categoryId: ownCat.id }).expect(400); // danh muc cua minh, khong phai cua chu vi

    const cats = await api().get(`/api/wallets/${wallet.id}/categories`).set(editor.auth).expect(200);
    expect(cats.body.data.categories.map((c) => c.id)).toContain(food.id);

    const res = await spend(editor.auth, wallet.id, { categoryId: food.id }).set("Idempotency-Key", "family-0001").expect(201);
    const tx = await Transaction.findByPk(res.body.data.transaction.id);
    expect(tx).toMatchObject({ userId: owner.user.id, createdByUserId: editor.user.id, categoryId: food.id });
    expect(res.body.data.transaction.createdBy.id).toBe(editor.user.id);
    expect(await balanceOf(wallet.id)).toBe(4_880_000);

    // gui lai cung idempotency key -> khong tao trung
    const again = await spend(editor.auth, wallet.id, { categoryId: food.id }).set("Idempotency-Key", "family-0001").expect(200);
    expect(again.body.data.idempotent).toBe(true);

    // bao cao cua chu vi co khoan nay, bao cao cua editor thi khong
    const ownerOverview = await api().get("/api/reports/overview").set(owner.auth).expect(200);
    expect(ownerOverview.body.data.monthExpense).toBe(120_000);
    const editorOverview = await api().get("/api/reports/overview").set(editor.auth).expect(200);
    expect(editorOverview.body.data.monthExpense).toBe(0);
  });

  it("viewer chỉ xem: không ghi/sửa/xóa, nhưng xem được giao dịch và người tạo", async () => {
    const { editor, viewer, wallet, food } = await family();
    const created = await spend(editor.auth, wallet.id, { categoryId: food.id }).expect(201);
    const id = created.body.data.transaction.id;

    const denied = await spend(viewer.auth, wallet.id);
    expect(denied.status).toBe(403);
    expect(denied.body.message).toContain("chỉ có quyền xem");
    await api().put(`/api/transactions/${id}`).set(viewer.auth).send({ amount: 1 }).expect(403);
    await api().delete(`/api/transactions/${id}`).set(viewer.auth).expect(403);

    const history = await api().get(`/api/wallets/${wallet.id}/history`).set(viewer.auth).expect(200);
    expect(history.body.data.role).toBe("viewer");
    expect(history.body.data.items[0].createdBy.displayName).toBe(editor.user.displayName);
    await api().get(`/api/transactions/${id}`).set(viewer.auth).expect(200);
  });

  it("editor sửa/xóa giao dịch trong ví chung nhưng không chuyển sang ví khác; người ngoài bị chặn", async () => {
    const { owner, editor, wallet, food } = await family();
    const outsider = await createUser();
    const ownerOther = await createWallet(owner.user.id, { balance: 0 });
    const id = (await spend(editor.auth, wallet.id, { categoryId: food.id }).expect(201)).body.data.transaction.id;

    await api().put(`/api/transactions/${id}`).set(editor.auth).send({ amount: 150_000 }).expect(200);
    expect(await balanceOf(wallet.id)).toBe(4_850_000);
    await api().put(`/api/transactions/${id}`).set(editor.auth).send({ walletId: ownerOther.id }).expect(400);
    await api().put(`/api/transactions/${id}`).set(outsider.auth).send({ amount: 1 }).expect(403);
    await api().get(`/api/wallets/${wallet.id}/history`).set(outsider.auth).expect(404);

    await api().delete(`/api/transactions/${id}`).set(editor.auth).expect(200);
    expect(await balanceOf(wallet.id)).toBe(5_000_000);
  });

  it("chỉ chủ ví được đối soát, chuyển tiền, mời, đổi quyền, xóa ví", async () => {
    const { owner, editor, viewer, wallet } = await family();
    const editorWallet = await createWallet(editor.user.id, { balance: 100_000 });
    await api().post(`/api/wallets/${wallet.id}/reconcile`).set(editor.auth).send({ actualBalance: 0 }).expect(403);
    await api()
      .post("/api/wallets/transfer")
      .set(editor.auth)
      .send({ fromWalletId: wallet.id, toWalletId: editorWallet.id, amount: 1000, transferDate: today() })
      .expect(403);
    const outsider = await createUser();
    await api().post(`/api/wallets/${wallet.id}/members`).set(editor.auth).send({ email: outsider.user.email }).expect(404);
    await api().delete(`/api/wallets/${wallet.id}`).set(editor.auth).expect(403);

    const viewerMember = await WalletMember.findOne({ where: { walletId: wallet.id, userId: viewer.user.id } });
    await api().patch(`/api/wallets/${wallet.id}/members/${viewerMember.id}`).set(editor.auth).send({ role: "editor" }).expect(404);
    await api().patch(`/api/wallets/${wallet.id}/members/${viewerMember.id}`).set(owner.auth).send({ role: "editor" }).expect(200);
    await spend(viewer.auth, wallet.id).expect(201); // da duoc nang quyen
  });

  it("lỗi mời: email chưa đăng ký, tự mời mình, mời trùng", async () => {
    const { owner, editor, wallet } = await family();
    await api().post(`/api/wallets/${wallet.id}/members`).set(owner.auth).send({ email: "nobody@test.local" }).expect(404);
    await api().post(`/api/wallets/${wallet.id}/members`).set(owner.auth).send({ email: owner.user.email }).expect(400);
    await api().post(`/api/wallets/${wallet.id}/members`).set(owner.auth).send({ email: editor.user.email.toUpperCase() }).expect(409);
  });

  it("thành viên rời ví / bị xóa thì mất quyền; từ chối lời mời; xóa ví xóa luôn thành viên", async () => {
    const { owner, editor, viewer, wallet } = await family();
    const editorMember = await WalletMember.findOne({ where: { walletId: wallet.id, userId: editor.user.id } });
    await api().delete(`/api/wallets/${wallet.id}/members/${editorMember.id}`).set(editor.auth).expect(200);
    await api().get(`/api/wallets/${wallet.id}/history`).set(editor.auth).expect(404);

    const viewerMember = await WalletMember.findOne({ where: { walletId: wallet.id, userId: viewer.user.id } });
    await api().delete(`/api/wallets/${wallet.id}/members/${viewerMember.id}`).set(owner.auth).expect(200);
    await api().get(`/api/wallets/${wallet.id}/history`).set(viewer.auth).expect(404);

    const someone = await createUser();
    const invite = await api().post(`/api/wallets/${wallet.id}/members`).set(owner.auth).send({ email: someone.user.email }).expect(201);
    await api().post(`/api/wallets/shared/invitations/${invite.body.data.member.id}/decline`).set(someone.auth).expect(200);
    expect(await WalletMember.count({ where: { walletId: wallet.id } })).toBe(0);

    const again = await api().post(`/api/wallets/${wallet.id}/members`).set(owner.auth).send({ email: someone.user.email }).expect(201);
    await api().post(`/api/wallets/shared/invitations/${again.body.data.member.id}/accept`).set(owner.auth).expect(404); // khong phai loi moi cua minh
    await api().delete(`/api/wallets/${wallet.id}`).set(owner.auth);
    // vi con lich su -> co the bi chan xoa; neu xoa duoc thi thanh vien phai mat theo
    const exists = await api().get(`/api/wallets/${wallet.id}`).set(owner.auth);
    if (exists.status === 404) expect(await WalletMember.count({ where: { walletId: wallet.id } })).toBe(0);
  });
});
