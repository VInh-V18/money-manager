/**
 * Kiem thu tich hop (API + MySQL that): Mau chi nhanh, Thong bao.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/templates-notifications.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { api, createUser, createWallet, createCategory, balanceOf } from "../helpers/factory.js";
import { sequelize, ExpenseTemplate, Notification, Transaction } from "../../src/models/index.js";

afterAll(() => sequelize.close());

describe("Mẫu chi nhanh", () => {
  it("ví / danh mục phải của mình và đúng loại", async () => {
    const { user, auth } = await createUser();
    const other = await createUser();
    const foreignWallet = await createWallet(other.user.id);
    const income = await createCategory(user.id, "income");
    const create = (body) => api().post("/api/templates").set(auth).send({ name: "Cà phê", ...body });
    expect((await create({ walletId: foreignWallet.id })).status).toBe(400);
    expect((await create({ type: "expense", categoryId: income.id })).status).toBe(400);
    expect((await create({ type: "income", categoryId: income.id })).status).toBe(201);
  });

  it("dùng mẫu: tạo giao dịch theo mẫu, trừ ví, tăng lượt dùng; ghi đè được số tiền", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 100_000 });
    const cat = await createCategory(user.id, "expense");
    const created = await api().post("/api/templates").set(auth)
      .send({ name: "Gửi xe", walletId: w.id, categoryId: cat.id, defaultAmount: 5_000 });
    const id = created.body.data.template.id;

    const first = await api().post(`/api/templates/${id}/use`).set(auth).send({});
    expect(first.status).toBe(201);
    expect(first.body.data.transaction).toMatchObject({ type: "expense", categoryId: cat.id, description: "Gửi xe" });
    const second = await api().post(`/api/templates/${id}/use`).set(auth).send({ amount: 7_000 });
    expect(second.status).toBe(201);

    expect(await balanceOf(w.id)).toBe(88_000);
    expect(await Transaction.count({ where: { userId: user.id } })).toBe(2);
    expect((await ExpenseTemplate.findByPk(id)).usageCount).toBe(2);
  });

  it("mẫu chưa có ví hoặc số tiền thì báo lỗi; không dùng được mẫu hay ví của người khác", async () => {
    const { user, auth } = await createUser();
    const other = await createUser();
    const tpl = await ExpenseTemplate.create({ userId: user.id, name: "Trống", type: "expense" });
    const use = (headers, body = {}) => api().post(`/api/templates/${tpl.id}/use`).set(headers).send(body);
    expect((await use(auth)).status).toBe(400);
    const w = await createWallet(user.id, { balance: 10_000 });
    expect((await use(auth, { walletId: w.id })).status).toBe(400);
    expect((await use(other.auth, { walletId: w.id, amount: 1_000 })).status).toBe(403);
    expect(await balanceOf(w.id)).toBe(10_000);
    // mau cua minh nhung ghi de sang vi nguoi khac -> bi chan
    const foreignWallet = await createWallet(other.user.id, { balance: 10_000 });
    const stolen = await use(auth, { walletId: foreignWallet.id, amount: 1_000 });
    expect([400, 403, 404]).toContain(stolen.status);
    expect(await balanceOf(foreignWallet.id)).toBe(10_000);
  });

  it("danh sách: mẫu ghim lên đầu, rồi đến mẫu dùng nhiều", async () => {
    const { user, auth } = await createUser();
    await ExpenseTemplate.bulkCreate([
      { userId: user.id, name: "Ít dùng", type: "expense", usageCount: 1 },
      { userId: user.id, name: "Hay dùng", type: "expense", usageCount: 9 },
      { userId: user.id, name: "Ghim", type: "expense", usageCount: 0, isPinned: true },
    ]);
    const res = await api().get("/api/templates").set(auth);
    expect(res.body.data.items.map((t) => t.name)).toEqual(["Ghim", "Hay dùng", "Ít dùng"]);
  });
});

describe("Thông báo", () => {
  const seed = (userId, n, extra = {}) =>
    Notification.bulkCreate(
      Array.from({ length: n }, (_, i) => ({ userId, type: "low_balance", title: `TB ${i}`, message: "m", ...extra }))
    );

  it("phân trang, đếm chưa đọc, đánh dấu đã đọc từng cái và tất cả, xoá cái đã đọc", async () => {
    const { user, auth } = await createUser();
    await seed(user.id, 3);
    await seed(user.id, 2, { isRead: true });

    const page = await api().get("/api/notifications?limit=2&page=2").set(auth);
    expect(page.body.data.pagination).toEqual({ page: 2, limit: 2, total: 5, totalPages: 3 });
    expect(page.body.data.unreadCount).toBe(3);
    const unread = await api().get("/api/notifications?unread=true").set(auth);
    expect(unread.body.data.items).toHaveLength(3);

    const target = unread.body.data.items[0].id;
    expect((await api().put(`/api/notifications/${target}/read`).set(auth)).status).toBe(200);
    expect((await api().get("/api/notifications/unread-count").set(auth)).body.data.unreadCount).toBe(2);

    await api().put("/api/notifications/mark-all-read").set(auth).expect(200);
    expect((await api().get("/api/notifications/unread-count").set(auth)).body.data.unreadCount).toBe(0);
    const cleared = await api().delete("/api/notifications/read-all").set(auth);
    expect(cleared.body.data.deleted).toBe(5);
  });

  it("không đọc / xoá được thông báo của người khác; giới hạn tối đa 50 mỗi trang", async () => {
    const { auth } = await createUser();
    const other = await createUser();
    const [foreign] = await seed(other.user.id, 1);
    expect((await api().put(`/api/notifications/${foreign.id}/read`).set(auth)).status).toBe(403);
    expect((await api().delete(`/api/notifications/${foreign.id}`).set(auth)).status).toBe(403);
    await foreign.reload();
    expect(foreign.isRead).toBe(false);
    const huge = await api().get("/api/notifications?limit=1000").set(auth);
    expect(huge.body.data.pagination.limit).toBe(50);
  });
});
