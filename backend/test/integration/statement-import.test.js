/**
 * Kiem thu tich hop (API + MySQL that): Nhap sao ke ngan hang / vi.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/statement-import.test.js
 */

import { describe, it, expect, afterAll, afterEach } from "vitest";
import ExcelJS from "exceljs";
import { api, createUser, createWallet, createCategory, balanceOf } from "../helpers/factory.js";
import { sequelize, Transaction } from "../../src/models/index.js";
import { detectLayout } from "../../src/services/statementImportService.js";
import { setLlmProviderForTesting } from "../../src/ai/llm/index.js";
import { createScriptedLlm } from "../helpers/fakeLlm.js";

afterAll(() => sequelize.close());
afterEach(() => setLlmProviderForTesting(null));

const VCB_CSV = [
  "NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM (VIETCOMBANK)",
  "SAO KÊ TÀI KHOẢN,,,,,,",
  "Số tài khoản: 0011000000000,,,,,,",
  "STT,Ngày giao dịch,Số tham chiếu,Số tiền ghi nợ,Số tiền ghi có,Số dư,Nội dung chi tiết",
  '1,01/12/2026,FT26335001,"150.000",,"9.850.000",GRAB*TRIP HCM 0112',
  '2,02/12/2026 08:15:30,FT26336002,,"15.000.000","24.850.000",CTY ABC TRA LUONG THANG 11',
  '3,03/12/2026,FT26337003,"45.000",,"24.805.000",HIGHLANDS COFFEE Q1',
  '4,03/12/2026,FT26337004,"1.250.000",,"23.555.000","Thanh toan hoa don, the tin dung"',
  "Tổng cộng,,,1.445.000,15.000.000,,",
].join("\r\n");

const upload = (auth, walletId, buffer, filename, extra = {}) => {
  const req = api().post("/api/imports/statement/preview").set(auth).field("walletId", String(walletId));
  for (const [k, v] of Object.entries(extra)) req.field(k, String(v));
  return req.attach("file", buffer, { filename });
};

const momoXlsx = async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Lịch sử giao dịch");
  ws.addRow(["LỊCH SỬ GIAO DỊCH VÍ MOMO"]);
  ws.addRow([]);
  ws.addRow(["Thời gian", "Loại giao dịch", "Số tiền", "Nội dung", "Mã giao dịch"]);
  ws.addRow([new Date(Date.UTC(2026, 11, 1)), "Thanh toán", -50_000, "Thanh toán Shopee", "MM001"]);
  ws.addRow([new Date(Date.UTC(2026, 11, 2)), "Nhận tiền", "+200.000", "Nhận tiền từ NGUYEN VAN B", "MM002"]);
  ws.addRow([new Date(Date.UTC(2026, 11, 2)), "Thanh toán", "30.000", "Thanh toán Be", "MM003"]);
  return Buffer.from(await wb.xlsx.writeBuffer());
};

describe("Nhập sao kê ngân hàng / ví", () => {
  it("nhận diện tiêu đề + ngân hàng, bỏ dòng tổng cộng, tách ghi nợ / ghi có", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 10_000_000 });
    const res = await upload(auth, wallet.id, Buffer.from(VCB_CSV, "utf8"), "saoke.csv").expect(200);
    const data = res.body.data;
    expect(data.bank).toBe("VCB");
    expect(data.rows).toHaveLength(4);
    expect(data.rows[0]).toMatchObject({ date: "2026-12-01", type: "expense", amount: 150_000, reference: "FT26335001" });
    expect(data.rows[1]).toMatchObject({ date: "2026-12-02", type: "income", amount: 15_000_000 });
    expect(data.rows[3].description).toBe("Thanh toan hoa don, the tin dung");
  });

  it("Excel kiểu MoMo: số tiền có dấu + cột loại giao dịch, ô ngày dạng Date", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 1_000_000 });
    const res = await upload(auth, wallet.id, await momoXlsx(), "momo.xlsx").expect(200);
    const { rows, bank } = res.body.data;
    expect(bank).toBe("MOMO");
    expect(rows.map((r) => [r.date, r.type, r.amount])).toEqual([
      ["2026-12-01", "expense", 50_000],
      ["2026-12-02", "income", 200_000],
      ["2026-12-02", "expense", 30_000],
    ]);
  });

  it("gợi ý danh mục theo lịch sử, từ khoá và AI; đánh dấu giao dịch đã ghi tay", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 10_000_000 });
    const anUong = await createCategory(user.id, "expense", { name: "Ăn uống" });
    const diChuyen = await createCategory(user.id, "expense", { name: "Di chuyển" });
    const luong = await createCategory(user.id, "income", { name: "Lương" });
    // lich su: highlands -> an uong; khoan 45k ngay 03/12 da ghi tay
    await Transaction.bulkCreate([
      { userId: user.id, walletId: wallet.id, type: "expense", amount: 59_000, description: "Highlands coffee", categoryId: anUong.id, transactionDate: "2026-11-20" },
      { userId: user.id, walletId: wallet.id, type: "expense", amount: 45_000, description: "cà phê", transactionDate: "2026-12-03" },
    ]);
    setLlmProviderForTesting(
      createScriptedLlm([
        (req) => {
          const lines = req.messages[0].content.split("\n").filter((l) => /^\d+\. /.test(l));
          const grabIndex = lines.findIndex((l) => l.includes("GRAB"));
          return { text: JSON.stringify({ items: [{ i: grabIndex, categoryId: diChuyen.id }, { i: 99, categoryId: 1 }] }) };
        },
      ])
    );

    const res = await upload(auth, wallet.id, Buffer.from(VCB_CSV, "utf8"), "saoke.csv", { useAi: true }).expect(200);
    const rows = res.body.data.rows;
    const byRef = Object.fromEntries(rows.map((r) => [r.reference, r]));
    expect(byRef.FT26337003).toMatchObject({ categoryId: anUong.id, categorySource: "history", duplicateOfId: expect.any(Number), selected: false });
    expect(byRef.FT26336002).toMatchObject({ categoryId: luong.id, categorySource: "keyword" });
    expect(byRef.FT26335001).toMatchObject({ categoryId: diChuyen.id, categorySource: "ai" });
    expect(res.body.data.stats.duplicates).toBe(1);
  });

  it("ghi các dòng đã chọn, bấm nhập lần 2 không nhân đôi (theo số tham chiếu)", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 1_000_000 });
    const preview = await upload(auth, wallet.id, Buffer.from(VCB_CSV, "utf8"), "saoke.csv").expect(200);
    const rows = preview.body.data.rows.filter((r) => r.selected);

    const first = await api().post("/api/imports/statement/commit").set(auth).send({ walletId: wallet.id, bank: "VCB", rows }).expect(200);
    expect(first.body.data).toMatchObject({ imported: 4, skipped: 0, failed: 0 });
    expect(await balanceOf(wallet.id)).toBe(1_000_000 - 150_000 + 15_000_000 - 45_000 - 1_250_000);
    const tx = await Transaction.findOne({ where: { walletId: wallet.id, type: "income" } });
    expect(tx.metadata).toMatchObject({ source: "bank_import", importRef: "FT26336002", bank: "VCB" });

    const again = await api().post("/api/imports/statement/commit").set(auth).send({ walletId: wallet.id, rows }).expect(200);
    expect(again.body.data).toMatchObject({ imported: 0, skipped: 4 });

    // preview lan nua -> tat ca bi danh dau trung
    const preview2 = await upload(auth, wallet.id, Buffer.from(VCB_CSV, "utf8"), "saoke.csv").expect(200);
    expect(preview2.body.data.stats.duplicates).toBe(4);
  });

  it("từ chối file không nhận diện được, sai định dạng, ví / danh mục của người khác", async () => {
    const { user, auth } = await createUser();
    const other = await createUser();
    const wallet = await createWallet(user.id);
    const theirWallet = await createWallet(other.user.id);
    const theirCat = await createCategory(other.user.id, "expense");

    const bad = await upload(auth, wallet.id, Buffer.from("a,b,c\n1,2,3", "utf8"), "x.csv");
    expect(bad.status).toBe(400);
    expect((await upload(auth, wallet.id, Buffer.from("hello"), "x.pdf")).status).toBe(400);
    expect((await upload(auth, theirWallet.id, Buffer.from(VCB_CSV, "utf8"), "saoke.csv")).status).toBe(400);

    const row = { date: "2026-12-01", type: "expense", amount: 1000, description: "x", categoryId: theirCat.id };
    const commit = await api().post("/api/imports/statement/commit").set(auth).send({ walletId: wallet.id, rows: [row] });
    expect(commit.status).toBe(400);
    const badDate = await api().post("/api/imports/statement/commit").set(auth).send({ walletId: wallet.id, rows: [{ ...row, categoryId: null, date: "2026-02-30" }] });
    expect(badDate.status).toBe(400);
  });

  it("detectLayout không nhầm 'co' trong 'con lại' và chọn dòng tiêu đề nhiều cột nhất", () => {
    const layout = detectLayout([
      ["Ngày", "Số tiền còn lại"],
      ["Ngày GD", "Ghi nợ", "Ghi có", "Nội dung", "Số dư"],
    ]);
    expect(layout.headerRow).toBe(1);
    expect(layout.columns).toMatchObject({ date: 0, debit: 1, credit: 2, description: 3, balance: 4 });
  });
});
