/**
 * Kiem thu tich hop (API + MySQL that): #3 Phan quyen quan tri, Schema cap nhat khong ghi de gia tri mac dinh (loi do zod v4), #5 Lich chi co dinh, #7 Kiem tra quyen so huu khoa ngoai, #18 Ngan sach nghiem ngat + #22 danh muc con, #15 Rollover ngan sach tuan....
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/review-fixes.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import {
  api,
  createUser,
  createWallet,
  createCategory,
  balanceOf,
  countTransactions,
  parallel,
  today,
} from "../helpers/factory.js";
import env from "../../src/config/env.js";
import { createApp } from "../../src/app.js";
import request from "supertest";
import {
  sequelize,
  User,
  Budget,
  FinancialGoal,
  Debt,
  FixedExpense,
  Transaction,
  Notification,
  ActivityLog,
  StoredFile,
} from "../../src/models/index.js";
import { generateDueFixedExpenses } from "../../src/services/fixedExpenseService.js";
import { performBudgetRollover } from "../../src/services/budgetService.js";
import { budgetWarningJob, debtOverdueJob, withJobLock } from "../../src/jobs/cronJobs.js";
import { cleanupOrphanReceipts } from "../../src/services/fileService.js";
import { shiftDate } from "../../src/ai/tools/helpers.js";
import { sleep } from "../../src/utils/async.js";

afterAll(() => sequelize.close());

// PNG 1x1 hop le
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);
const mondayOf = (dateStr) => {
  const d = new Date(`${dateStr}T00:00:00`);
  return shiftDate(dateStr, -((d.getDay() + 6) % 7));
};

describe("#3 Phân quyền quản trị", () => {
  const withRole = (role) => createUser({ role });

  it("AUDITOR/SUPPORT chỉ được xem, không đổi được vai trò (kể cả của mình)", async () => {
    for (const role of ["AUDITOR", "SUPPORT"]) {
      const staff = await withRole(role);
      expect((await api().get("/api/admin/dashboard").set(staff.auth)).status).toBe(200);
      const self = await api().put(`/api/admin/users/${staff.user.id}/role`).set(staff.auth).send({ role: "SUPER_ADMIN" });
      expect(self.status).toBe(403);
      await staff.user.reload();
      expect(staff.user.role).toBe(role);
    }
  });

  it("ADMIN không cấp được ADMIN/SUPER_ADMIN, không sửa được SUPER_ADMIN; mọi thay đổi có log", async () => {
    const admin = await withRole("ADMIN");
    const target = await createUser();
    const boss = await withRole("SUPER_ADMIN");
    expect((await api().put(`/api/admin/users/${target.user.id}/role`).set(admin.auth).send({ role: "ADMIN" })).status).toBe(403);
    expect((await api().put(`/api/admin/users/${boss.user.id}/role`).set(admin.auth).send({ role: "USER" })).status).toBe(403);
    expect((await api().put(`/api/admin/users/${target.user.id}/role`).set(admin.auth).send({ role: "SUPPORT" })).status).toBe(200);
    expect(await ActivityLog.count({ where: { userId: admin.user.id, action: "admin_change_role", entityId: target.user.id } })).toBe(1);
  });

  it("không ai tự đổi vai trò; SUPER_ADMIN cuối cùng không bị hạ cấp", async () => {
    await User.update({ role: "USER" }, { where: { role: "SUPER_ADMIN" } });
    const boss = await withRole("SUPER_ADMIN");
    expect((await api().put(`/api/admin/users/${boss.user.id}/role`).set(boss.auth).send({ role: "USER" })).status).toBe(403);
    const other = await createUser();
    expect((await api().put(`/api/admin/users/${other.user.id}/role`).set(boss.auth).send({ role: "ADMIN" })).status).toBe(200);
    const boss2 = await withRole("SUPER_ADMIN");
    // con 2 SUPER_ADMIN -> ha cap 1 nguoi duoc
    expect((await api().put(`/api/admin/users/${boss.user.id}/role`).set(boss2.auth).send({ role: "ADMIN" })).status).toBe(200);
  });
});

describe("Schema cập nhật không ghi đè giá trị mặc định (lỗi do zod v4)", () => {
  it("đổi tên mục tiêu không reset số tiền đã tích lũy; sửa ngân sách giữ chế độ nghiêm ngặt", async () => {
    const { user, auth } = await createUser();
    const g = await FinancialGoal.create({ userId: user.id, name: "Laptop", targetAmount: 1_000_000, currentAmount: 400_000, startDate: today() });
    await api().put(`/api/goals/${g.id}`).set(auth).send({ name: "Laptop mới" }).expect(200);
    await g.reload();
    expect(Number(g.currentAmount)).toBe(400_000);

    const b = await Budget.create({ userId: user.id, name: "Tuần", amount: 500_000, period: "weekly", startDate: today(), strictMode: true, warnThreshold: 70 });
    await api().put(`/api/budgets/${b.id}`).set(auth).send({ amount: 600_000 }).expect(200);
    await b.reload();
    expect(b.period).toBe("weekly");
    expect(b.strictMode).toBe(true);
    expect(b.warnThreshold).toBe(70);
  });

  it("sửa ghi chú khoản nợ không xóa số đã trả; sửa chi cố định giữ tần suất", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id);
    const d = await Debt.create({ userId: user.id, type: "owed_by_me", personName: "An", amount: 500_000, paidAmount: 200_000, borrowedDate: today() });
    await api().put(`/api/debts/${d.id}`).set(auth).send({ note: "nhắc tháng sau" }).expect(200);
    await d.reload();
    expect(Number(d.paidAmount)).toBe(200_000);

    const fe = await FixedExpense.create({ userId: user.id, walletId: w.id, name: "Net", amount: 200_000, frequency: "weekly", startDate: today(), nextDueDate: today(), autoDeduct: false });
    await api().put(`/api/fixed-expenses/${fe.id}`).set(auth).send({ amount: 250_000 }).expect(200);
    await fe.reload();
    expect(fe.frequency).toBe("weekly");
    expect(fe.autoDeduct).toBe(false);
  });
});

describe("#5 Lịch chi cố định", () => {
  it("tạo với ngày bắt đầu trong quá khứ: không trừ bù các kỳ đã qua", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 10_000_000 });
    const start = shiftDate(today(), -95);
    const res = await api().post("/api/fixed-expenses").set(auth).send({ walletId: w.id, name: "Gym", amount: 300_000, frequency: "monthly", startDate: start });
    expect(res.status).toBe(201);
    expect(res.body.data.fixedExpense.nextDueDate >= today()).toBe(true);
    await generateDueFixedExpenses(user.id);
    expect(await balanceOf(w.id)).toBeGreaterThanOrEqual(9_700_000);
  });

  it("đổi tần suất sau khi đã trừ: không tạo lại giao dịch cho kỳ cũ", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 10_000_000 });
    const fe = await FixedExpense.create({ userId: user.id, walletId: w.id, name: "Nhà", amount: 1_000_000, frequency: "monthly", startDate: shiftDate(today(), -60), nextDueDate: today(), autoDeduct: true });
    await generateDueFixedExpenses(user.id);
    expect(await countTransactions({ fixedExpenseId: fe.id })).toBe(1);

    await api().put(`/api/fixed-expenses/${fe.id}`).set(auth).send({ frequency: "weekly" }).expect(200);
    await fe.reload();
    expect(fe.nextDueDate > today()).toBe(true);
    for (let i = 0; i < 3; i += 1) await generateDueFixedExpenses(user.id);
    expect(await countTransactions({ fixedExpenseId: fe.id })).toBe(1);
    expect(await balanceOf(w.id)).toBe(9_000_000);
  });
});

describe("#7 Kiểm tra quyền sở hữu khóa ngoại", () => {
  it("không gắn được ví / danh mục của người khác vào ngân sách, mẫu, chi cố định, mục tiêu, nợ", async () => {
    const me = await createUser();
    const other = await createUser();
    const theirWallet = await createWallet(other.user.id);
    const theirCat = await createCategory(other.user.id, "expense", { name: "Bí mật" });
    const d = today();
    const cases = [
      ["/api/budgets", { name: "x", amount: 1000, categoryId: theirCat.id, startDate: d }],
      ["/api/templates", { name: "x", walletId: theirWallet.id }],
      ["/api/templates", { name: "x", categoryId: theirCat.id }],
      ["/api/fixed-expenses", { walletId: theirWallet.id, name: "x", amount: 1000, startDate: d }],
      ["/api/goals", { name: "x", targetAmount: 1000, startDate: d, walletId: theirWallet.id }],
      ["/api/debts", { type: "owed_by_me", personName: "x", amount: 1000, borrowedDate: d, walletId: theirWallet.id }],
    ];
    for (const [url, body] of cases) {
      const res = await api().post(url).set(me.auth).send(body);
      expect(res.status, url).toBe(400);
      expect(JSON.stringify(res.body)).not.toContain("Bí mật");
    }
  });

  it("mẫu cũ trỏ tới danh mục người khác không tạo được giao dịch", async () => {
    const me = await createUser();
    const other = await createUser();
    const w = await createWallet(me.user.id, { balance: 100_000 });
    const theirCat = await createCategory(other.user.id, "expense");
    const { ExpenseTemplate } = await import("../../src/models/index.js");
    const t = await ExpenseTemplate.create({ userId: me.user.id, name: "cũ", walletId: w.id, categoryId: theirCat.id, defaultAmount: 1000, type: "expense" });
    const res = await api().post(`/api/templates/${t.id}/use`).set(me.auth).send({ amount: 1000 });
    expect(res.status).toBe(400);
    expect(await balanceOf(w.id)).toBe(100_000);
  });
});

describe("#18 Ngân sách nghiêm ngặt + #22 danh mục con", () => {
  it("chặn khoản chi vượt ngân sách strict, tính cả danh mục con, đồng thời không lọt", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 10_000_000 });
    const food = await createCategory(user.id, "expense", { name: "Ăn uống" });
    const coffee = await createCategory(user.id, "expense", { name: "Cà phê", parentId: food.id });
    await Budget.create({ userId: user.id, name: "Ăn uống", categoryId: food.id, amount: 100_000, period: "monthly", startDate: today().slice(0, 8) + "01", strictMode: true });

    expect((await api().post("/api/transactions").set(auth).send({ walletId: w.id, type: "expense", amount: 40_000, categoryId: coffee.id, transactionDate: today() })).status).toBe(201);
    const results = await parallel(4, () =>
      api().post("/api/transactions").set(auth).send({ walletId: w.id, type: "expense", amount: 25_000, categoryId: food.id, transactionDate: today() })
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    expect(results.find((r) => r.status === 400).body.message).toMatch(/nghiêm ngặt/);

    const summary = await api().get("/api/budgets/summary").set(auth);
    const b = (summary.body.data.items || summary.body.data.budgets || summary.body.data).find((x) => x.name === "Ăn uống");
    expect(b.spent).toBe(90_000);
  });

  it("ngân sách không strict vẫn cho chi vượt", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 1_000_000 });
    await Budget.create({ userId: user.id, name: "Tổng", amount: 10_000, period: "monthly", startDate: today().slice(0, 8) + "01" });
    expect((await api().post("/api/transactions").set(auth).send({ walletId: w.id, type: "expense", amount: 50_000, transactionDate: today() })).status).toBe(201);
  });
});

describe("#15 Rollover ngân sách tuần", () => {
  it("chạy vào thứ 2: mang phần dư tuần trước sang, chạy lại không cộng dồn", async () => {
    const { user } = await createUser();
    const w = await createWallet(user.id, { balance: 10_000_000 });
    const monday = mondayOf(today());
    const lastWeekDay = shiftDate(monday, -3);
    const b = await Budget.create({ userId: user.id, name: "Tuần", amount: 700_000, period: "weekly", startDate: shiftDate(monday, -14), rolloverEnabled: true });
    await Transaction.create({ userId: user.id, walletId: w.id, type: "expense", amount: 200_000, transactionDate: lastWeekDay });

    await performBudgetRollover(user.id, monday);
    await b.reload();
    expect(Number(b.rolloverAmount)).toBe(500_000);
    await performBudgetRollover(user.id, monday);
    await b.reload();
    expect(Number(b.rolloverAmount)).toBe(500_000);
  });
});

describe("#14 Báo cáo tuần", () => {
  it("giao dịch Chủ nhật thuộc tuần bắt đầu từ thứ 2 trước đó", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id);
    await Transaction.create({ userId: user.id, walletId: w.id, type: "expense", amount: 70_000, transactionDate: "2026-11-29" }); // CN
    const res = await api().get("/api/reports/weekly-stats?fromDate=2026-11-23&toDate=2026-11-29").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0]).toMatchObject({ weekStart: "2026-11-23", weekEnd: "2026-11-29", expense: 70_000 });
  });
});

describe("#9 Validate khoảng ngày báo cáo", () => {
  it("từ chối ngày sai định dạng, ngày không tồn tại, khoảng quá lớn", async () => {
    const { auth } = await createUser();
    for (const q of [
      "fromDate=abc&toDate=2026-01-01",
      "fromDate=2026-02-30&toDate=2026-03-01",
      "fromDate=1000-01-01&toDate=9999-12-31",
      "fromDate=2026-05-01&toDate=2026-01-01",
      "fromDate=2026-01-01&toDate=2026-01-02%0D%0AX-Injected:1",
    ]) {
      const res = await api().get(`/api/reports/daily-stats?${q}`).set(auth);
      expect(res.status, q).toBe(400);
    }
    expect((await api().get("/api/reports/export/csv?fromDate=2026-01-01&toDate=2026-01-31").set(auth)).status).toBe(200);
  });
});

describe("#19 CSV injection", () => {
  it("mô tả dạng công thức được vô hiệu khi xuất CSV", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id);
    await Transaction.create({ userId: user.id, walletId: w.id, type: "income", amount: 1000, description: '=HYPERLINK("http://evil","bấm")', transactionDate: today() });
    const res = await api().get(`/api/reports/export/csv?fromDate=${today()}&toDate=${today()}`).set(auth);
    expect(res.text).toContain(`"'=HYPERLINK(""http://evil"",""bấm"")"`);
    expect(res.text).toContain(",1000,");
  });
});

describe("#10 Khôi phục backup", () => {
  it("bỏ qua giao dịch đã xóa, không cho khôi phục cùng file 2 lần", async () => {
    const src = await createUser();
    const w = await createWallet(src.user.id, { name: "Ví nguồn", balance: 0 });
    await api().post("/api/transactions").set(src.auth).send({ walletId: w.id, type: "income", amount: 300_000, transactionDate: today() });
    const del = await api().post("/api/transactions").set(src.auth).send({ walletId: w.id, type: "income", amount: 999_000, transactionDate: today() });
    await api().delete(`/api/transactions/${del.body.data.transaction.id}`).set(src.auth).expect(200);
    const backup = await api().get("/api/reports/export/backup-json").set(src.auth);
    expect(backup.status).toBe(200);
    expect(JSON.stringify(backup.body)).not.toMatch(/twoFactorSecret|hashedPassword/);

    const dst = await createUser();
    const file = Buffer.from(JSON.stringify(backup.body));
    const r1 = await api().post("/api/reports/import/backup-json").set(dst.auth).attach("backup", file, { filename: "b.json", contentType: "application/json" });
    expect(r1.status).toBe(200);
    expect(r1.body.data.transactions).toBe(1);
    const restored = await Transaction.findAll({ where: { userId: dst.user.id } });
    expect(restored.map((t) => Number(t.amount))).toEqual([300_000]);

    const r2 = await api().post("/api/reports/import/backup-json").set(dst.auth).attach("backup", file, { filename: "b.json", contentType: "application/json" });
    expect(r2.status).toBe(409);
    expect(await Transaction.count({ where: { userId: dst.user.id } })).toBe(1);
  });
});

describe("#12 File riêng tư", () => {
  it("ảnh hóa đơn chỉ chủ sở hữu xem được; /uploads không còn công khai", async () => {
    const owner = await createUser();
    const stranger = await createUser();
    const up = await api().post("/api/transactions/receipt").set(owner.auth).attach("receipt", PNG, { filename: "r.png", contentType: "image/png" });
    expect(up.status).toBe(200);
    const url = up.body.data.receiptUrl;
    expect(url).toMatch(/^\/api\/files\/[0-9a-f-]{36}$/);

    const mine = await api().get(url).set(owner.auth);
    expect(mine.status).toBe(200);
    expect(mine.headers["content-type"]).toBe("image/png");
    expect((await api().get(url).set(stranger.auth)).status).toBe(404);
    expect((await api().get(url)).status).toBe(401);
    expect((await api().get("/uploads/anything.png")).status).toBe(404);
  });

  it("file giả mạo đuôi ảnh bị từ chối; không gắn được ảnh của người khác", async () => {
    const owner = await createUser();
    const other = await createUser();
    const fake = await api().post("/api/transactions/receipt").set(owner.auth).attach("receipt", Buffer.from("<script>alert(1)</script>".padEnd(64)), { filename: "x.png", contentType: "image/png" });
    expect(fake.status).toBe(400);

    const theirs = (await api().post("/api/transactions/receipt").set(other.auth).attach("receipt", PNG, { filename: "r.png", contentType: "image/png" })).body.data.receiptUrl;
    const w = await createWallet(owner.user.id);
    const res = await api().post("/api/transactions").set(owner.auth).send({ walletId: w.id, type: "income", amount: 1, transactionDate: today(), receiptUrl: theirs });
    expect(res.status).toBe(400);
    const bad = await api().post("/api/transactions").set(owner.auth).send({ walletId: w.id, type: "income", amount: 1, transactionDate: today(), receiptUrl: "javascript:alert(1)" });
    expect(bad.status).toBe(400);
  });

  it("đổi avatar xóa file cũ; dọn ảnh hóa đơn không gắn giao dịch", async () => {
    const { user, auth } = await createUser();
    const a1 = (await api().post("/api/auth/avatar").set(auth).attach("avatar", PNG, { filename: "a.png", contentType: "image/png" })).body.data.avatarUrl;
    const a2 = (await api().post("/api/auth/avatar").set(auth).attach("avatar", PNG, { filename: "b.png", contentType: "image/png" })).body.data.avatarUrl;
    expect(a1).not.toBe(a2);
    expect(await StoredFile.count({ where: { userId: user.id, kind: "avatar" } })).toBe(1);

    const w = await createWallet(user.id);
    const used = (await api().post("/api/transactions/receipt").set(auth).attach("receipt", PNG, { filename: "r.png", contentType: "image/png" })).body.data.receiptUrl;
    await api().post("/api/transactions").set(auth).send({ walletId: w.id, type: "income", amount: 1, transactionDate: today(), receiptUrl: used }).expect(201);
    await api().post("/api/transactions/receipt").set(auth).attach("receipt", PNG, { filename: "r.png", contentType: "image/png" });
    await StoredFile.update({ createdAt: new Date(Date.now() - 48 * 3600 * 1000) }, { where: { userId: user.id, kind: "receipt" }, silent: true });
    expect(await cleanupOrphanReceipts(24)).toBeGreaterThanOrEqual(1);
    expect(await StoredFile.count({ where: { userId: user.id, kind: "receipt" } })).toBe(1);
  });
});

describe("#16 #25 Cron", () => {
  it("cảnh báo ngân sách chỉ gửi 1 lần mỗi kỳ", async () => {
    const { user } = await createUser();
    const w = await createWallet(user.id);
    const b = await Budget.create({ userId: user.id, name: "Spam?", amount: 10_000, period: "monthly", startDate: today().slice(0, 8) + "01" });
    await Transaction.create({ userId: user.id, walletId: w.id, type: "expense", amount: 50_000, transactionDate: today() });
    await budgetWarningJob();
    await budgetWarningJob();
    expect(await Notification.count({ where: { userId: user.id, type: "budget_exceeded" } })).toBe(1);
    expect(b.id).toBeTruthy();
  });

  it("thông báo nợ dùng số còn lại; khoản vừa quá hạn được báo ngay", async () => {
    const { user } = await createUser();
    await Debt.create({ userId: user.id, type: "owed_by_me", personName: "Bình", amount: 500_000, paidAmount: 300_000, borrowedDate: shiftDate(today(), -30), dueDate: shiftDate(today(), -1) });
    await debtOverdueJob();
    const n = await Notification.findOne({ where: { userId: user.id, type: "debt_due" } });
    expect(n.message).toContain("200.000");
  });

  it("khóa job: 2 instance chạy cùng lúc thì chỉ 1 thực thi", async () => {
    let runs = 0;
    const slow = async () => {
      runs += 1;
      await sleep(300);
    };
    const [a, b] = await Promise.all([withJobLock("test_job", slow), withJobLock("test_job", slow)]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(runs).toBe(1);
  });
});

describe("#17 #20 Mục tiêu & nợ", () => {
  it("mục tiêu quá hạn vẫn nạp được tiền", async () => {
    const { user, auth } = await createUser();
    const g = await FinancialGoal.create({ userId: user.id, name: "Trễ", targetAmount: 100_000, startDate: shiftDate(today(), -60), targetDate: shiftDate(today(), -1), status: "overdue" });
    const res = await api().post(`/api/goals/${g.id}/add`).set(auth).send({ amount: 100_000 });
    expect(res.status).toBe(200);
    expect(res.body.data.goal.status).toBe("completed");
  });

  it("không cho số đã trả vượt tổng nợ; trạng thái tự tính lại", async () => {
    const { auth } = await createUser();
    const bad = await api().post("/api/debts").set(auth).send({ type: "owed_by_me", personName: "C", amount: 100, paidAmount: 200, borrowedDate: today() });
    expect(bad.status).toBe(400);
    const d = (await api().post("/api/debts").set(auth).send({ type: "owed_by_me", personName: "C", amount: 100, paidAmount: 40, borrowedDate: today() })).body.data.debt;
    expect((await api().put(`/api/debts/${d.id}`).set(auth).send({ amount: 30 })).status).toBe(400);
    const paid = await api().put(`/api/debts/${d.id}`).set(auth).send({ paidAmount: 100 });
    expect(paid.body.data.debt.status).toBe("paid");
  });
});

describe("#24 CORS production", () => {
  it("production không chấp nhận origin localhost", async () => {
    const original = { nodeEnv: env.NODE_ENV, urls: env.CLIENT_URLS };
    env.NODE_ENV = "production";
    env.CLIENT_URLS = ["https://money.example.com"];
    try {
      const prodApp = createApp();
      const res = await request(prodApp).options("/api/health").set("Origin", "http://localhost:5173").set("Access-Control-Request-Method", "GET");
      expect(res.headers["access-control-allow-origin"]).toBeUndefined();
      const ok = await request(prodApp).options("/api/health").set("Origin", "https://money.example.com").set("Access-Control-Request-Method", "GET");
      expect(ok.headers["access-control-allow-origin"]).toBe("https://money.example.com");
    } finally {
      env.NODE_ENV = original.nodeEnv;
      env.CLIENT_URLS = original.urls;
    }
  });
});

describe("Lọc giao dịch theo tag", () => {
  it("trả đúng giao dịch có tag", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id);
    await api().post("/api/transactions").set(auth).send({ walletId: w.id, type: "income", amount: 1, transactionDate: today(), metadata: { tags: ["du-lich"] } });
    await api().post("/api/transactions").set(auth).send({ walletId: w.id, type: "income", amount: 2, transactionDate: today(), metadata: { tags: ["an-uong"] } });
    const res = await api().get("/api/transactions?tag=du-lich").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data.items.map((t) => Number(t.amount))).toEqual([1]);
  });
});

describe("#22 Danh mục cha-con", () => {
  it("không tạo được vòng lặp A → B → A", async () => {
    const { user, auth } = await createUser();
    const a = await createCategory(user.id, "expense", { name: "A" });
    const b = await createCategory(user.id, "expense", { name: "B", parentId: a.id });
    const c = await createCategory(user.id, "expense", { name: "C", parentId: b.id });
    expect((await api().put(`/api/categories/${a.id}`).set(auth).send({ parentId: b.id })).status).toBe(400);
    expect((await api().put(`/api/categories/${a.id}`).set(auth).send({ parentId: c.id })).status).toBe(400);
    expect((await api().put(`/api/categories/${c.id}`).set(auth).send({ parentId: a.id })).status).toBe(200);
  });
});
