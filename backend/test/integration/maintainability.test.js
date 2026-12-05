/**
 * Hoi quy cho dot tai cau truc "de bao tri": hanh vi phai giu nguyen sau khi gom code dung chung,
 * va cac loi tim thay trong luc ra soat.
 */
import { describe, it, expect, afterAll } from "vitest";
import { api, createUser, createWallet, createCategory } from "../helpers/factory.js";
import { sequelize, Transaction, FinancialGoal } from "../../src/models/index.js";
import { formatDate, today } from "../../src/utils/date.js";

afterAll(async () => {
  await sequelize.close();
});

describe("Gợi ý ngân sách", () => {
  it("lấy trọn tháng trước theo giờ ứng dụng (không lệch 1 ngày vì UTC)", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id);
    const category = await createCategory(user.id, "expense");
    const now = today();
    const firstOfPrev = formatDate(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    const lastOfPrev = formatDate(new Date(now.getFullYear(), now.getMonth(), 0));
    const lastOfTwoAgo = formatDate(new Date(now.getFullYear(), now.getMonth() - 1, 0));
    for (const [transactionDate, amount] of [
      [firstOfPrev, 100_000],
      [lastOfPrev, 200_000],
      [lastOfTwoAgo, 400_000],
    ]) {
      await Transaction.create({ userId: user.id, walletId: wallet.id, categoryId: category.id, type: "expense", amount, baseAmount: amount, transactionDate });
    }

    const res = await api().get("/api/budgets/suggestions").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data.range).toEqual({ from: firstOfPrev, to: lastOfPrev });
    const item = res.body.data.items.find((i) => i.categoryId === category.id);
    expect(item.spent).toBe(300_000);
    expect(item.count).toBe(2);
  });
});

describe("Quyền sở hữu tài nguyên /:id", () => {
  it("404 khi không có, 403 khi của người khác, 200 khi của mình", async () => {
    const owner = await createUser();
    const other = await createUser();
    const goal = await FinancialGoal.create({ userId: owner.user.id, name: "Mua xe", targetAmount: 1_000_000, startDate: formatDate(today()) });

    expect((await api().get(`/api/goals/${goal.id}`).set(owner.auth)).status).toBe(200);
    const foreign = await api().put(`/api/goals/${goal.id}`).set(other.auth).send({ name: "Chiếm" });
    expect(foreign.status).toBe(403);
    const missing = await api().delete("/api/goals/999999999").set(owner.auth);
    expect(missing.status).toBe(404);
    expect(missing.body.success).toBe(false);
    expect(await FinancialGoal.findByPk(goal.id)).not.toBeNull();
  });
});

describe("Xuất báo cáo sau khi tách services/export", () => {
  it("PDF dùng font tiếng Việt từ assets/fonts, Excel và CSV vẫn tải được", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id);
    const category = await createCategory(user.id, "expense");
    await Transaction.create({ userId: user.id, walletId: wallet.id, categoryId: category.id, type: "expense", amount: 75_000, baseAmount: 75_000, transactionDate: formatDate(today()), description: "Bún chả" });

    const pdf = await api().get("/api/reports/export/pdf").set(auth).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.body.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.body.includes(Buffer.from("DejaVuSans"))).toBe(true);

    const xlsx = await api().get("/api/reports/export/excel").set(auth);
    expect(xlsx.status).toBe(200);
    const csv = await api().get("/api/reports/export/csv").set(auth);
    expect(csv.status).toBe(200);
    expect(csv.text).toContain("Bún chả");
  });
});
