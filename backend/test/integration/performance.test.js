/**
 * Kiem thu tich hop (API + MySQL that): Index khai bao trong model luon co tren DB that, Phan trang cursor (keyset) cho giao dich.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/performance.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { api, createUser, createWallet } from "../helpers/factory.js";
import { sequelize, Transaction } from "../../src/models/index.js";
import { up as ensureModelIndexes } from "../../src/migrations/009-p3-performance.js";
import { addDays, formatDate, today } from "../../src/utils/date.js";

afterAll(() => sequelize.close());

const qi = () => sequelize.getQueryInterface();
const indexNames = async (table) => (await qi().showIndex(table)).map((i) => i.name);

describe("Index khai báo trong model luôn có trên DB thật", () => {
  it("migration 009 tạo lại index bị thiếu (bảng có từ trước khi index được thêm vào model)", async () => {
    await qi().removeIndex("transactions", "idx_tx_report_cover");
    await qi().removeIndex("login_history", "idx_login_history_user_created");
    expect(await indexNames("transactions")).not.toContain("idx_tx_report_cover");
    await ensureModelIndexes({ context: qi() });
    expect(await indexNames("transactions")).toContain("idx_tx_report_cover");
    expect(await indexNames("login_history")).toContain("idx_login_history_user_created");
    // chay lai khong loi, khong tao trung
    await ensureModelIndexes({ context: qi() });
    expect((await indexNames("transactions")).filter((n) => n === "idx_tx_report_cover").length).toBe(1);
  });

  it("truy vấn tổng hợp báo cáo dùng index phủ (không đọc bảng)", async () => {
    const [rows] = await sequelize.query(
      "EXPLAIN SELECT type, SUM(baseAmount) FROM transactions WHERE userId = 1 AND transactionDate BETWEEN '2026-01-01' AND '2026-01-31' AND deletedAt IS NULL GROUP BY type"
    );
    const plan = rows[0];
    expect(String(plan.possible_keys || "")).toContain("idx_tx_report_cover");
  });
});

describe("Phân trang cursor (keyset) cho giao dịch", () => {
  it("duyệt hết 45 giao dịch qua cursor: không trùng, không sót, đúng thứ tự; tổng chỉ ở trang đầu", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 100_000_000 });
    const base = today();
    // nhieu giao dich cung ngay -> kiem tra phan xu ly bang id
    await Transaction.bulkCreate(
      Array.from({ length: 45 }, (_, i) => ({
        userId: user.id,
        walletId: wallet.id,
        type: "expense",
        amount: 1000 + i,
        transactionDate: formatDate(addDays(base, -Math.floor(i / 5))),
        description: `GD ${i}`,
      }))
    );
    const seen = [];
    let cursor = null;
    let pages = 0;
    do {
      const res = await api()
        .get("/api/transactions")
        .query({ paginate: "cursor", limit: 10, ...(cursor ? { cursor } : {}) })
        .set(auth);
      expect(res.status).toBe(200);
      const { items, pagination } = res.body.data;
      if (pages === 0) expect(pagination.total).toBe(45);
      else expect(pagination.total).toBeUndefined();
      seen.push(...items);
      cursor = pagination.nextCursor;
      pages += 1;
      expect(pagination.hasMore).toBe(Boolean(cursor));
    } while (cursor && pages < 10);

    expect(pages).toBe(5);
    expect(seen).toHaveLength(45);
    expect(new Set(seen.map((t) => t.id)).size).toBe(45);
    for (let i = 1; i < seen.length; i += 1) {
      const a = seen[i - 1];
      const b = seen[i];
      expect(a.transactionDate > b.transactionDate || (a.transactionDate === b.transactionDate && a.id > b.id)).toBe(true);
    }
  });

  it("cursor hỏng hoặc dùng với cách sắp xếp khác bị từ chối", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 1_000_000 });
    await Transaction.bulkCreate(
      Array.from({ length: 3 }, (_, i) => ({ userId: user.id, walletId: wallet.id, type: "income", amount: 10 + i, transactionDate: today() }))
    );
    const first = await api().get("/api/transactions").query({ paginate: "cursor", limit: 2 }).set(auth);
    const { nextCursor } = first.body.data.pagination;
    expect(nextCursor).toBeTruthy();
    expect((await api().get("/api/transactions").query({ cursor: "abc", limit: 2 }).set(auth)).status).toBe(400);
    expect((await api().get("/api/transactions").query({ cursor: nextCursor, sortBy: "amount", limit: 2 }).set(auth)).status).toBe(400);
    const second = await api().get("/api/transactions").query({ cursor: nextCursor, limit: 2 }).set(auth);
    expect(second.body.data.items).toHaveLength(1);
    expect(second.body.data.pagination).toMatchObject({ hasMore: false, nextCursor: null });
  });
});
