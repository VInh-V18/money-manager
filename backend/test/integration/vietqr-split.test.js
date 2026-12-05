/**
 * Kiem thu tich hop (API + MySQL that): VietQR — noi dung ma, Chia tien — tinh phan, Tai khoan nhan tien + QR, Chia tien nhom.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/vietqr-split.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { api, createUser, createWallet, createCategory, balanceOf, today } from "../helpers/factory.js";
import { sequelize, Debt, Transaction, BankEvent, Notification } from "../../src/models/index.js";
import { buildVietQrPayload, crc16ccitt, parseTlv, sanitizeQrMessage } from "../../src/utils/vietqr.js";
import { computeShares } from "../../src/services/billSplitService.js";

afterAll(() => sequelize.close());

const addAccount = (auth, body = {}) =>
  api().post("/api/bank-accounts").set(auth).send({ bankBin: "970436", accountNumber: "0011 0000 12345", accountName: "Nguyễn Văn Vinh", ...body });

describe("VietQR — nội dung mã", () => {
  it("CRC16-CCITT đúng chuẩn (vector kiểm thử 123456789 -> 29B1)", () => {
    expect(crc16ccitt("123456789")).toBe("29B1");
  });

  it("dựng payload EMVCo: tài khoản, số tiền, nội dung không dấu, CRC hợp lệ", () => {
    const payload = buildVietQrPayload({ bin: "970436", accountNumber: "0011000012345", amount: 150000, message: "Trả tiền ăn lẩu tối thứ Sáu!!" });
    const top = parseTlv(payload);
    expect(top["00"]).toBe("01");
    expect(top["01"]).toBe("12");
    const merchant = parseTlv(top["38"]);
    expect(merchant["00"]).toBe("A000000727");
    expect(merchant["02"]).toBe("QRIBFTTA");
    expect(parseTlv(merchant["01"])).toEqual({ "00": "970436", "01": "0011000012345" });
    expect(top["53"]).toBe("704");
    expect(top["54"]).toBe("150000");
    expect(top["58"]).toBe("VN");
    expect(parseTlv(top["62"])["08"]).toBe("Tra tien an lau toi thu S");
    expect(top["63"]).toBe(crc16ccitt(payload.slice(0, -4)));
    // khong so tien -> ma tinh (11), khong co truong 54
    const fixed = parseTlv(buildVietQrPayload({ bin: "970422", accountNumber: "123456789" }));
    expect(fixed["01"]).toBe("11");
    expect(fixed["54"]).toBeUndefined();
    expect(() => buildVietQrPayload({ bin: "97", accountNumber: "1" })).toThrow();
  });

  it("làm sạch nội dung chuyển khoản", () => {
    expect(sanitizeQrMessage("Đặng   Thị Ánh #1")).toBe("Dang Thi Anh 1");
    expect(sanitizeQrMessage("")).toBe("");
  });
});

describe("Chia tiền — tính phần", () => {
  it("chia đều: phần lẻ người trả hoá đơn chịu; VND không có số lẻ", () => {
    expect(computeShares({ totalAmount: 100000, mode: "equal", includeMe: true, participants: [{ name: "A" }, { name: "B" }], decimals: 0 })).toEqual({
      myShareCents: 3333400,
      shares: [3333300, 3333300],
    });
    expect(computeShares({ totalAmount: 100000, mode: "equal", includeMe: false, participants: [{ name: "A" }, { name: "B" }, { name: "C" }], decimals: 0 })).toEqual({
      myShareCents: 0,
      shares: [3333400, 3333300, 3333300],
    });
    expect(() => computeShares({ totalAmount: 500, mode: "custom", includeMe: true, myShare: 100, participants: [{ name: "A", amount: 300 }], decimals: 0 })).toThrow(
      /phải bằng tổng/
    );
  });
});

describe("Tài khoản nhận tiền + QR", () => {
  it("thêm / mặc định / tạo QR nhận tiền", async () => {
    const { auth } = await createUser();
    const first = (await addAccount(auth).expect(201)).body.data.account;
    expect(first).toMatchObject({ bankCode: "VCB", accountNumber: "001100001234" + "5", accountName: "NGUYEN VAN VINH", isDefault: true });
    const second = (await addAccount(auth, { bankBin: "970422", accountNumber: "9999999999", isDefault: true }).expect(201)).body.data.account;
    const list = (await api().get("/api/bank-accounts").set(auth).expect(200)).body.data.accounts;
    expect(list.map((a) => [a.id, a.isDefault])).toEqual([
      [second.id, true],
      [first.id, false],
    ]);
    await addAccount(auth, { bankBin: "12" }).expect(400);

    const qr = (await api().post("/api/bank-accounts/qr").set(auth).send({ amount: 50000, message: "Tiền cà phê" }).expect(200)).body.data;
    expect(qr.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(qr.account.id).toBe(second.id);
    expect(parseTlv(qr.payload)["54"]).toBe("50000");
    expect((await api().get("/api/bank-accounts/banks").set(auth).expect(200)).body.data.banks.length).toBeGreaterThan(20);
  });
});

describe("Chia tiền nhóm", () => {
  it("1 giao dịch chi tổng + khoản nợ cho từng người, QR thu nợ có mã đối soát", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 2_000_000 });
    const anUong = await createCategory(user.id, "expense", { name: "Ăn uống" });
    await addAccount(auth).expect(201);
    const res = await api()
      .post("/api/bill-splits")
      .set(auth)
      .send({
        title: "Lẩu tối thứ Sáu",
        totalAmount: 1_000_000,
        walletId: wallet.id,
        categoryId: anUong.id,
        splitDate: today(),
        participants: [{ name: "Lan" }, { name: "Minh" }, { name: "Tú", phone: "0900000000" }],
      });
    expect(res.status).toBe(201);
    const split = res.body.data.split;
    expect(split).toMatchObject({ totalAmount: 1_000_000, myShare: 250_000, owed: 750_000, collected: 0, settled: false });
    expect(split.participants.map((p) => [p.name, p.amount])).toEqual([
      ["Lan", 250000],
      ["Minh", 250000],
      ["Tú", 250000],
    ]);
    expect(await balanceOf(wallet.id)).toBe(1_000_000);
    const tx = await Transaction.findByPk(split.transactionId);
    expect(tx).toMatchObject({ type: "expense", categoryId: anUong.id, description: "Lẩu tối thứ Sáu" });
    expect(Number(tx.amount)).toBe(1_000_000);

    const lan = split.participants[0];
    expect(lan.paymentCode).toMatch(/^MM[A-HJ-NP-Z2-9]{6}$/);
    const qr = (await api().get(`/api/debts/${lan.debtId}/qr`).set(auth).expect(200)).body.data;
    expect(qr.amount).toBe(250000);
    expect(qr.message).toBe(`${lan.paymentCode} Lan`);
    expect(parseTlv(parseTlv(qr.payload)["62"])["08"]).toBe(`${lan.paymentCode} Lan`);

    const list = (await api().get("/api/bill-splits").set(auth).expect(200)).body.data.splits;
    expect(list).toHaveLength(1);
  });

  it("chuyển khoản có mã đối soát -> webhook ngân hàng tự gạch nợ (trả một phần, trả đủ, trả dư)", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 1_000_000 });
    await addAccount(auth).expect(201);
    const split = (
      await api()
        .post("/api/bill-splits")
        .set(auth)
        .send({ title: "Karaoke", totalAmount: 600_000, walletId: wallet.id, splitDate: today(), participants: [{ name: "Hoa" }, { name: "Nam" }] })
        .expect(201)
    ).body.data.split;
    const [hoa, nam] = split.participants;
    const conn = (await api().post("/api/bank-connections").set(auth).send({ provider: "sepay", name: "VCB", walletId: wallet.id }).expect(201)).body.data;
    let id = 7_000_000 + Math.floor(Math.random() * 1000) * 10;
    const pay = (amount, content) =>
      api()
        .post(`/api/bank-webhooks/sepay/${conn.token}`)
        .send({ id: ++id, gateway: "MBBank", transactionDate: `${today()} 20:15:00`, accountNumber: "1", content, transferType: "in", transferAmount: amount, referenceCode: `R${id}` })
        .expect(200);

    await pay(100_000, `MBVCB.123456.${hoa.paymentCode} Hoa.CT tu 0123`);
    let hoaDebt = await Debt.findByPk(hoa.debtId);
    expect(Number(hoaDebt.paidAmount)).toBe(100_000);
    expect(hoaDebt.status).toBe("active");
    await pay(100_000, `${hoa.paymentCode.toLowerCase()} hoa tra not`);
    hoaDebt = await Debt.findByPk(hoa.debtId);
    expect(hoaDebt.status).toBe("paid");
    expect(await balanceOf(wallet.id)).toBe(600_000);

    const event = await BankEvent.findOne({ where: { userId: user.id, debtId: hoa.debtId }, order: [["id", "DESC"]] });
    const payTx = await Transaction.findByPk(event.transactionId);
    expect(payTx).toMatchObject({ type: "income", description: "Hoa trả nợ" });
    expect(payTx.metadata).toMatchObject({ source: "debt_payment", debtId: hoa.debtId, provider: "sepay" });
    const note = await Notification.findOne({ where: { userId: user.id, type: "bank_transaction" }, order: [["id", "DESC"]] });
    expect(note.title).toBe("Hoa đã trả 100.000đ");
    expect(note.message).toContain("đã trả đủ");

    // tra du hon so con lai -> ghi nhu tien vao thuong, khong dung vao khoan no
    const res = await pay(500_000, `${nam.paymentCode} Nam`);
    expect(res.body.imported).toBe(1);
    expect(Number((await Debt.findByPk(nam.debtId)).paidAmount)).toBe(0);

    const detail = (await api().get(`/api/bill-splits/${split.id}`).set(auth).expect(200)).body.data.split;
    expect(detail).toMatchObject({ collected: 200_000, settled: false });
    // da co nguoi tra -> khong xoa duoc
    await api().delete(`/api/bill-splits/${split.id}`).set(auth).expect(400);
  });

  it("xoá lần chia tiền khi chưa ai trả: hoàn giao dịch + xoá khoản nợ", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 500_000 });
    const split = (
      await api()
        .post("/api/bill-splits")
        .set(auth)
        .send({ title: "Taxi", totalAmount: 300_000, walletId: wallet.id, splitDate: today(), mode: "custom", myShare: 100_000, participants: [{ name: "An", amount: 200_000 }] })
        .expect(201)
    ).body.data.split;
    expect(await balanceOf(wallet.id)).toBe(200_000);
    await api().delete(`/api/bill-splits/${split.id}`).set(auth).expect(200);
    expect(await balanceOf(wallet.id)).toBe(500_000);
    expect(await Debt.count({ where: { userId: user.id } })).toBe(0);
    await api().get(`/api/bill-splits/${split.id}`).set(auth).expect(404);
  });

  it("chặn dữ liệu sai: tổng phần lệch, ví người khác, QR cho khoản mình nợ", async () => {
    const a = await createUser();
    const b = await createUser();
    const wallet = await createWallet(a.user.id, { balance: 1_000_000 });
    const other = await createWallet(b.user.id);
    const base = { title: "X", totalAmount: 300_000, splitDate: today(), participants: [{ name: "An", amount: 100_000 }] };
    await api().post("/api/bill-splits").set(a.auth).send({ ...base, walletId: wallet.id, mode: "custom", myShare: 100_000 }).expect(400);
    await api().post("/api/bill-splits").set(a.auth).send({ ...base, walletId: other.id }).expect(400);
    await api().post("/api/bill-splits").set(a.auth).send({ ...base, walletId: wallet.id, participants: [] }).expect(400);
    const mine = await Debt.create({ userId: a.user.id, type: "owed_by_me", personName: "Chủ nhà", amount: 100, borrowedDate: today() });
    await api().get(`/api/debts/${mine.id}/qr`).set(a.auth).expect(400);
    await api().get(`/api/debts/${mine.id}/qr`).set(b.auth).expect(404);
  });
});
