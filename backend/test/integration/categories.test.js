/**
 * Kiem thu tich hop (API + MySQL that): Danh muc: tao va doc, Danh muc: sua, Danh muc: xoa.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/categories.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { api, createUser, createWallet, createCategory, today } from "../helpers/factory.js";
import { sequelize, Category } from "../../src/models/index.js";

afterAll(() => sequelize.close());

describe("Danh mục: tạo và đọc", () => {
  it("tạo danh mục con cùng loại, danh sách lọc theo loại kèm danh mục con", async () => {
    const { auth } = await createUser();
    const parent = await api().post("/api/categories").set(auth).send({ name: "Ăn uống", type: "expense" });
    expect(parent.status).toBe(201);
    const child = await api().post("/api/categories").set(auth)
      .send({ name: "Cà phê", type: "expense", parentId: parent.body.data.category.id });
    expect(child.status).toBe(201);
    await api().post("/api/categories").set(auth).send({ name: "Lương", type: "income" });

    const list = await api().get("/api/categories?type=expense").set(auth);
    expect(list.status).toBe(200);
    const names = list.body.data.categories.map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(["Ăn uống", "Cà phê"]));
    expect(names).not.toContain("Lương");
    const withChild = list.body.data.categories.find((c) => c.name === "Ăn uống");
    expect(withChild.children.map((c) => c.name)).toEqual(["Cà phê"]);
  });

  it("danh mục cha khác loại hoặc của người khác bị từ chối (400)", async () => {
    const { user, auth } = await createUser();
    const other = await createUser();
    const income = await createCategory(user.id, "income");
    const foreign = await createCategory(other.user.id, "expense");

    const wrongType = await api().post("/api/categories").set(auth)
      .send({ name: "X", type: "expense", parentId: income.id });
    expect(wrongType.status).toBe(400);
    const notMine = await api().post("/api/categories").set(auth)
      .send({ name: "Y", type: "expense", parentId: foreign.id });
    expect(notMine.status).toBe(400);
  });

  it("dữ liệu sai → 400 kèm danh sách lỗi theo trường", async () => {
    const { auth } = await createUser();
    const res = await api().post("/api/categories").set(auth).send({ name: "", type: "other" });
    expect(res.status).toBe(400);
    expect(res.body.errors.map((e) => e.field)).toEqual(expect.arrayContaining(["name", "type"]));
  });

  it("đọc danh mục của người khác → 403, không tồn tại → 404", async () => {
    const { auth } = await createUser();
    const other = await createUser();
    const foreign = await createCategory(other.user.id);
    expect((await api().get(`/api/categories/${foreign.id}`).set(auth)).status).toBe(403);
    expect((await api().get("/api/categories/999999999").set(auth)).status).toBe(404);
  });
});

describe("Danh mục: sửa", () => {
  it("không đổi được loại thu/chi (trường type bị bỏ qua)", async () => {
    const { user, auth } = await createUser();
    const cat = await createCategory(user.id, "expense");
    const res = await api().put(`/api/categories/${cat.id}`).set(auth).send({ name: "Mới", type: "income" });
    expect(res.status).toBe(200);
    await cat.reload();
    expect(cat.name).toBe("Mới");
    expect(cat.type).toBe("expense");
  });

  it("không chọn chính nó, danh mục khác loại hay của người khác làm cha", async () => {
    const { user, auth } = await createUser();
    const other = await createUser();
    const cat = await createCategory(user.id, "expense");
    const income = await createCategory(user.id, "income");
    const foreign = await createCategory(other.user.id, "expense");
    for (const parentId of [cat.id, income.id, foreign.id]) {
      const res = await api().put(`/api/categories/${cat.id}`).set(auth).send({ parentId });
      expect(res.status).toBe(400);
    }
    const detach = await api().put(`/api/categories/${cat.id}`).set(auth).send({ parentId: null });
    expect(detach.status).toBe(200);
  });

  it("không sửa được danh mục của người khác", async () => {
    const { auth } = await createUser();
    const other = await createUser();
    const foreign = await createCategory(other.user.id);
    const res = await api().put(`/api/categories/${foreign.id}`).set(auth).send({ name: "Hack" });
    expect(res.status).toBe(403);
    await foreign.reload();
    expect(foreign.name).not.toBe("Hack");
  });
});

describe("Danh mục: xóa", () => {
  it("chặn xóa khi còn giao dịch, danh mục con hoặc là danh mục hệ thống", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 1_000_000 });
    const used = await createCategory(user.id, "expense");
    await api().post("/api/transactions").set(auth)
      .send({ walletId: w.id, categoryId: used.id, type: "expense", amount: 1000, transactionDate: today() });
    const parent = await createCategory(user.id, "expense");
    await createCategory(user.id, "expense", { parentId: parent.id });
    const system = await createCategory(user.id, "expense", { isSystem: true });

    const usedRes = await api().delete(`/api/categories/${used.id}`).set(auth);
    expect(usedRes.status).toBe(400);
    expect(usedRes.body.message).toMatch(/1 giao dịch/);
    const parentRes = await api().delete(`/api/categories/${parent.id}`).set(auth);
    expect(parentRes.status).toBe(400);
    expect(parentRes.body.message).toMatch(/1 danh mục con/);
    expect((await api().delete(`/api/categories/${system.id}`).set(auth)).status).toBe(400);
    expect(await Category.count({ where: { id: [used.id, parent.id, system.id] } })).toBe(3);
  });

  it("xóa mềm: biến khỏi danh sách nhưng vẫn còn trong DB", async () => {
    const { user, auth } = await createUser();
    const cat = await createCategory(user.id);
    expect((await api().delete(`/api/categories/${cat.id}`).set(auth)).status).toBe(200);
    const list = await api().get("/api/categories").set(auth);
    expect(list.body.data.categories.map((c) => c.id)).not.toContain(cat.id);
    const raw = await Category.findByPk(cat.id, { paranoid: false });
    expect(raw?.deletedAt).toBeTruthy();
  });

  it("không xóa được danh mục của người khác", async () => {
    const { auth } = await createUser();
    const other = await createUser();
    const foreign = await createCategory(other.user.id);
    expect((await api().delete(`/api/categories/${foreign.id}`).set(auth)).status).toBe(403);
    expect(await Category.findByPk(foreign.id)).not.toBeNull();
  });
});
