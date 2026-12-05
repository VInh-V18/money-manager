/**
 * Kiem thu tich hop (API + MySQL that): Quy tac phan loai — chuan hoa, Quy tac phan loai — CRUD + khop, Quy tac phan loai — tu hoc tu lua chon cua nguoi dung, Quy tac phan loai — ap dung cho giao dich chua co danh muc, Quy tac phan loai — nhap sao ke.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/category-rules.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { api, createUser, createWallet, createCategory, today } from "../helpers/factory.js";
import { sequelize, CategoryRule, Transaction } from "../../src/models/index.js";
import { learnKeyOf, normalizeForMatch, matchCategoryRule } from "../../src/services/categoryRuleService.js";

afterAll(() => sequelize.close());

const addRule = (auth, body) => api().post("/api/category-rules").set(auth).send(body);
const testRule = (auth, body) => api().post("/api/category-rules/test").set(auth).send(body).expect(200);

describe("Quy tắc phân loại — chuẩn hoá", () => {
  it("bỏ dấu, số, ký tự đặc biệt; khoá học bỏ từ chỉ thời gian", () => {
    expect(normalizeForMatch("Tiền điện THÁNG 11/2026 - EVN")).toBe("tien dien thang evn");
    expect(normalizeForMatch("Đổ xăng")).toBe("do xang");
    expect(learnKeyOf("Tiền điện tháng 11")).toBe("tien dien");
    expect(learnKeyOf("CT DEN:0123 NGUYEN VAN A chuyen tien an trua")).toBe("ct den nguyen van a");
    expect(learnKeyOf("Ăn")).toBeNull();
    expect(learnKeyOf("12345")).toBeNull();
  });
});

describe("Quy tắc phân loại — CRUD + khớp", () => {
  it("tạo / thử / sửa / xoá quy tắc; khớp theo ranh giới từ", async () => {
    const { user, auth } = await createUser();
    const diChuyen = await createCategory(user.id, "expense", { name: "Di chuyển" });
    const anUong = await createCategory(user.id, "expense", { name: "Ăn uống" });

    const res = await addRule(auth, { categoryId: diChuyen.id, pattern: "Grab" });
    expect(res.status).toBe(201);
    expect(res.body.data.rule).toMatchObject({ pattern: "grab", label: "Grab", matchType: "contains", type: "expense", source: "user" });

    const hit = await testRule(auth, { description: "Grab bike đi làm 25k", type: "expense" });
    expect(hit.body.data.match).toMatchObject({ categoryId: diChuyen.id, source: "user", category: { name: "Di chuyển" } });
    // "grabfood" la mot tu khac -> khong khop "grab"
    expect((await testRule(auth, { description: "Grabfood trưa", type: "expense" })).body.data.match).toBeNull();
    // khac loai thu/chi -> khong khop
    expect((await testRule(auth, { description: "Grab hoàn tiền", type: "income" })).body.data.match).toBeNull();

    const ruleId = res.body.data.rule.id;
    const upd = await api().put(`/api/category-rules/${ruleId}`).set(auth).send({ categoryId: anUong.id, pattern: "GrabFood", matchType: "starts_with" });
    expect(upd.status).toBe(200);
    expect(upd.body.data.rule).toMatchObject({ categoryId: anUong.id, pattern: "grabfood", matchType: "starts_with" });
    expect((await testRule(auth, { description: "GrabFood trưa", type: "expense" })).body.data.match.categoryId).toBe(anUong.id);

    const list = await api().get("/api/category-rules").set(auth).expect(200);
    expect(list.body.data.rules).toHaveLength(1);
    await api().delete(`/api/category-rules/${ruleId}`).set(auth).expect(200);
    await api().delete(`/api/category-rules/${ruleId}`).set(auth).expect(404);
  });

  it("điều kiện số tiền + ví + ưu tiên", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { name: "Thẻ tín dụng" });
    const other = await createWallet(user.id, { name: "Tiền mặt" });
    const diCho = await createCategory(user.id, "expense", { name: "Đi chợ" });
    const muaSam = await createCategory(user.id, "expense", { name: "Mua sắm lớn" });
    const theTd = await createCategory(user.id, "expense", { name: "Chi bằng thẻ" });
    await addRule(auth, { categoryId: diCho.id, pattern: "siêu thị", priority: 200 }).expect(201);
    await addRule(auth, { categoryId: muaSam.id, pattern: "siêu thị", minAmount: 500000, priority: 100 }).expect(201);
    await addRule(auth, { categoryId: theTd.id, pattern: "siêu thị", walletId: wallet.id, priority: 50 }).expect(201);

    const big = await testRule(auth, { description: "Siêu thị Winmart", type: "expense", amount: 1_200_000, walletId: other.id });
    expect(big.body.data.match.categoryId).toBe(muaSam.id);
    const small = await testRule(auth, { description: "Siêu thị Winmart", type: "expense", amount: 120_000, walletId: other.id });
    expect(small.body.data.match.categoryId).toBe(diCho.id);
    const byCard = await testRule(auth, { description: "Siêu thị Winmart", type: "expense", amount: 120_000, walletId: wallet.id });
    expect(byCard.body.data.match.categoryId).toBe(theTd.id);
  });

  it("chặn dữ liệu sai và quy tắc của người khác", async () => {
    const a = await createUser();
    const b = await createUser();
    const catA = await createCategory(a.user.id, "expense");
    const catB = await createCategory(b.user.id, "expense");
    expect((await addRule(a.auth, { categoryId: catA.id, pattern: "12 34" })).status).toBe(400);
    expect((await addRule(a.auth, { categoryId: catB.id, pattern: "cafe" })).status).toBe(400);
    expect((await addRule(a.auth, { categoryId: catA.id, pattern: "cafe", minAmount: 500, maxAmount: 100 })).status).toBe(400);
    const otherWallet = await createWallet(b.user.id);
    expect((await addRule(a.auth, { categoryId: catA.id, pattern: "cafe", walletId: otherWallet.id })).status).toBe(400);

    const rule = (await addRule(a.auth, { categoryId: catA.id, pattern: "cafe" }).expect(201)).body.data.rule;
    await api().put(`/api/category-rules/${rule.id}`).set(b.auth).send({ priority: 1 }).expect(404);
    await api().delete(`/api/category-rules/${rule.id}`).set(b.auth).expect(404);
    expect((await api().get("/api/category-rules").set(b.auth).expect(200)).body.data.rules).toHaveLength(0);
  });
});

describe("Quy tắc phân loại — tự học từ lựa chọn của người dùng", () => {
  it("chọn danh mục khi tạo giao dịch -> lần sau gợi ý đúng; sửa lại -> lần chọn mới nhất thắng", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 5_000_000 });
    const dienNuoc = await createCategory(user.id, "expense", { name: "Điện nước" });
    const hoaDon = await createCategory(user.id, "expense", { name: "Hoá đơn" });

    const tx = await api()
      .post("/api/transactions")
      .set(auth)
      .send({ walletId: wallet.id, type: "expense", amount: 850_000, transactionDate: today(), description: "Tiền điện tháng 11", categoryId: dienNuoc.id })
      .expect(201);
    const learned = (await api().get("/api/category-rules?source=learned").set(auth).expect(200)).body.data.rules;
    expect(learned).toHaveLength(1);
    expect(learned[0]).toMatchObject({ pattern: "tien dien", categoryId: dienNuoc.id, source: "learned", label: "Tiền điện tháng 11" });

    const suggest = await api().post("/api/ai/classify").set(auth).send({ text: "Tiền điện tháng 12", type: "expense" }).expect(200);
    expect(suggest.body.data.category.id).toBe(dienNuoc.id);
    expect(suggest.body.data.reason).toContain("Giống lần bạn chọn trước");

    // nguoi dung sua danh muc -> quy tac hoc cap nhat theo lan sua
    await api().put(`/api/transactions/${tx.body.data.transaction.id}`).set(auth).send({ categoryId: hoaDon.id }).expect(200);
    const after = (await api().get("/api/category-rules?source=learned").set(auth).expect(200)).body.data.rules;
    expect(after).toHaveLength(1);
    expect(after[0].categoryId).toBe(hoaDon.id);
    const again = await api().post("/api/ai/classify").set(auth).send({ text: "Tiền điện T12", type: "expense" }).expect(200);
    expect(again.body.data.category.id).toBe(hoaDon.id);
  });

  it("đúng mô tả đã từng sửa thắng quy tắc từ khoá chung; quy tắc chung vẫn áp cho mô tả khác", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 5_000_000 });
    const anUong = await createCategory(user.id, "expense", { name: "Ăn uống" });
    const congTac = await createCategory(user.id, "expense", { name: "Công tác" });
    await addRule(auth, { categoryId: anUong.id, pattern: "ăn trưa" }).expect(201);

    await api()
      .post("/api/transactions")
      .set(auth)
      .send({ walletId: wallet.id, type: "expense", amount: 90_000, transactionDate: today(), description: "Ăn trưa tiếp khách", categoryId: congTac.id })
      .expect(201);

    expect((await testRule(auth, { description: "Ăn trưa tiếp khách", type: "expense" })).body.data.match.categoryId).toBe(congTac.id);
    expect((await testRule(auth, { description: "Ăn trưa văn phòng", type: "expense" })).body.data.match.categoryId).toBe(anUong.id);
    // quy tac nguoi dung da cho dung danh muc -> khong sinh quy tac hoc thua
    await api()
      .post("/api/transactions")
      .set(auth)
      .send({ walletId: wallet.id, type: "expense", amount: 50_000, transactionDate: today(), description: "Ăn trưa", categoryId: anUong.id })
      .expect(201);
    expect(await CategoryRule.count({ where: { userId: user.id, source: "learned" } })).toBe(1);
  });

  it("thành viên ví chung không làm lệch quy tắc của chủ ví", async () => {
    const owner = await createUser();
    const member = await createUser();
    const shared = await createWallet(owner.user.id, { name: "Ví chung", balance: 1_000_000 });
    const cat = await createCategory(owner.user.id, "expense", { name: "Chợ" });
    const invite = await api().post(`/api/wallets/${shared.id}/members`).set(owner.auth).send({ email: member.user.email, role: "editor" }).expect(201);
    await api().post(`/api/wallets/shared/invitations/${invite.body.data.member.id}/accept`).set(member.auth).expect(200);
    await api()
      .post("/api/transactions")
      .set(member.auth)
      .send({ walletId: shared.id, type: "expense", amount: 40_000, transactionDate: today(), description: "Đi chợ sáng", categoryId: cat.id })
      .expect(201);
    expect(await CategoryRule.count({ where: { userId: owner.user.id } })).toBe(0);
    expect(await CategoryRule.count({ where: { userId: member.user.id } })).toBe(0);
  });

  it("xoá toàn bộ quy tắc tự học", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 1_000_000 });
    const cat = await createCategory(user.id, "expense");
    for (const description of ["Gửi xe", "Rửa xe", "Thay nhớt"]) {
      await api()
        .post("/api/transactions")
        .set(auth)
        .send({ walletId: wallet.id, type: "expense", amount: 10_000, transactionDate: today(), description, categoryId: cat.id })
        .expect(201);
    }
    const res = await api().delete("/api/category-rules/learned").set(auth).expect(200);
    expect(res.body.data.deleted).toBe(3);
    expect(await matchCategoryRule(user.id, { description: "Gửi xe", type: "expense" })).toBeNull();
  });
});

describe("Quy tắc phân loại — áp dụng cho giao dịch chưa có danh mục", () => {
  it("xem trước không ghi; áp dụng chỉ đụng giao dịch chưa phân loại", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 5_000_000 });
    const diChuyen = await createCategory(user.id, "expense", { name: "Di chuyển" });
    const khac = await createCategory(user.id, "expense", { name: "Khác" });
    const mk = (description, categoryId = null) =>
      Transaction.create({ userId: user.id, walletId: wallet.id, type: "expense", amount: 30000, description, categoryId, transactionDate: today() });
    const t1 = await mk("Grab về nhà");
    const t2 = await mk("Đi Grab ra sân bay");
    const t3 = await mk("Mua sách");
    const t4 = await mk("Grab cho mẹ", khac.id);
    const rule = (await addRule(auth, { categoryId: diChuyen.id, pattern: "grab" }).expect(201)).body.data.rule;

    const dry = await api().post("/api/category-rules/apply").set(auth).send({ dryRun: true }).expect(200);
    expect(dry.body.data).toMatchObject({ scanned: 3, updated: 2, dryRun: true });
    expect((await Transaction.findByPk(t1.id)).categoryId).toBeNull();

    const done = await api().post("/api/category-rules/apply").set(auth).send({}).expect(200);
    expect(done.body.data).toMatchObject({ updated: 2, dryRun: false });
    expect((await Transaction.findByPk(t1.id)).categoryId).toBe(diChuyen.id);
    expect((await Transaction.findByPk(t2.id)).categoryId).toBe(diChuyen.id);
    expect((await Transaction.findByPk(t3.id)).categoryId).toBeNull();
    expect((await Transaction.findByPk(t4.id)).categoryId).toBe(khac.id);
    expect((await CategoryRule.findByPk(rule.id)).hitCount).toBe(2);
  });
});

describe("Quy tắc phân loại — nhập sao kê", () => {
  const CSV = [
    "STT,Ngày giao dịch,Số tham chiếu,Số tiền ghi nợ,Số tiền ghi có,Số dư,Nội dung chi tiết",
    '1,01/12/2026,RR001,"150.000",,"9.850.000",GRAB*TRIP HCM 0112',
    '2,02/12/2026,RR002,"80.000",,"9.770.000",PHUC LONG Q3',
  ].join("\r\n");

  it("xem trước dùng quy tắc (nguồn 'rule'); chọn tay khi nhập -> học cho lần sau", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 10_000_000 });
    const diChuyen = await createCategory(user.id, "expense", { name: "Phương tiện" });
    const cafe = await createCategory(user.id, "expense", { name: "Cà phê" });
    await addRule(auth, { categoryId: diChuyen.id, pattern: "grab trip" }).expect(201);

    const preview = await api()
      .post("/api/imports/statement/preview")
      .set(auth)
      .field("walletId", String(wallet.id))
      .attach("file", Buffer.from(CSV, "utf8"), { filename: "sk.csv" })
      .expect(200);
    const [grab, phucLong] = preview.body.data.rows;
    expect(grab).toMatchObject({ categoryId: diChuyen.id, categorySource: "rule" });
    expect(phucLong.categoryId).toBeNull();

    await api()
      .post("/api/imports/statement/commit")
      .set(auth)
      .send({
        walletId: wallet.id,
        rows: [
          { ...grab, learn: false },
          { ...phucLong, categoryId: cafe.id, learn: true },
        ].map(({ line, date, type, amount, description, reference, categoryId, learn }) => ({ line, date, type, amount, description, reference, categoryId, learn })),
      })
      .expect(200);
    const learned = await CategoryRule.findAll({ where: { userId: user.id, source: "learned" }, raw: true });
    expect(learned.map((r) => [r.pattern, r.categoryId])).toEqual([["phuc long q", cafe.id]]);
    expect((await matchCategoryRule(user.id, { description: "PHUC LONG Q3 0412", type: "expense" }))?.categoryId).toBe(cafe.id);
  });
});
