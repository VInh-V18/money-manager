/**
 * Kiem thu tich hop (API + MySQL that): Telegram — webhook + lien ket, Telegram — nhap nhanh + lenh, Telegram — kenh thong bao.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/telegram.test.js
 */

import { describe, it, expect, afterAll, beforeAll, beforeEach, afterEach } from "vitest";
import { api, createUser, createWallet, createCategory, today } from "../helpers/factory.js";
import { sequelize, TelegramAccount, Transaction, AiPendingAction } from "../../src/models/index.js";
import env from "../../src/config/env.js";
import { setTelegramTransportForTesting, TelegramApiError } from "../../src/services/telegram/botApi.js";
import { resetTelegramStateForTesting } from "../../src/services/telegram/telegramBot.js";
import { createNotification } from "../../src/services/notificationService.js";
import { setLlmProviderForTesting } from "../../src/ai/llm/index.js";
import { createScriptedLlm } from "../helpers/fakeLlm.js";
import { sleep } from "../../src/utils/async.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

let calls = [];
let failWith = null;
let updateId = 1000;
let chatSeq = 880000;
const saved = {};

beforeAll(() => {
  for (const k of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_BOT_USERNAME"]) saved[k] = env[k];
  env.TELEGRAM_BOT_TOKEN = "123456:TEST";
  env.TELEGRAM_BOT_USERNAME = "mm_test_bot";
});
afterAll(async () => {
  Object.assign(env, saved);
  setTelegramTransportForTesting(null);
  await sequelize.close();
});
beforeEach(() => {
  calls = [];
  failWith = null;
  resetTelegramStateForTesting();
  setTelegramTransportForTesting(async (method, params) => {
    if (failWith && method === "sendMessage") throw failWith;
    calls.push({ method, params });
    if (method === "getFile") return { file_id: params.file_id, file_path: "photos/bill.png", file_size: PNG.length };
    if (method === "__download") return PNG;
    if (method === "sendMessage" || method === "sendPhoto") return { message_id: calls.length };
    return true;
  });
});
afterEach(() => setLlmProviderForTesting(null));

const hook = (update, secret = env.TELEGRAM_WEBHOOK_SECRET) => {
  const req = api().post("/api/telegram/webhook");
  if (secret !== null) req.set("X-Telegram-Bot-Api-Secret-Token", secret);
  return req.send({ update_id: ++updateId, ...update });
};
const text = (chatId, body, extra = {}) => hook({ message: { message_id: 1, date: 0, chat: { id: chatId, type: "private" }, from: { id: chatId, first_name: "Vinh", username: "vinh" }, text: body, ...extra } });
const sent = (method = "sendMessage") => calls.filter((c) => c.method === method);
const lastText = () => sent().at(-1)?.params.text || "";

/** Tao user + lien ket chat qua deep link nhu nguoi dung that */
const linkedUser = async () => {
  const u = await createUser();
  const chatId = ++chatSeq;
  const link = (await api().post("/api/telegram/link").set(u.auth).expect(200)).body.data;
  const code = link.deepLink.split("start=")[1];
  await text(chatId, `/start ${code}`).expect(200);
  return { ...u, chatId, code };
};

describe("Telegram — webhook + liên kết", () => {
  it("chặn webhook sai secret; liên kết bằng mã dùng một lần qua deep link", async () => {
    await hook({ message: {} }, null).expect(401);
    await hook({ message: {} }, "sai-secret").expect(401);
    // sai secret -> 401 truoc khi xem noi dung (khong lo cau truc qua loi 400)
    await api().post("/api/telegram/webhook").set("X-Telegram-Bot-Api-Secret-Token", "sai").send({ khong: "hop le" }).expect(401);
    await api().post("/api/telegram/webhook").set("X-Telegram-Bot-Api-Secret-Token", env.TELEGRAM_WEBHOOK_SECRET).send({ khong: "hop le" }).expect(400);

    const { user, auth, chatId, code } = await linkedUser();
    expect(lastText()).toContain("Đã kết nối");
    const status = (await api().get("/api/telegram").set(auth).expect(200)).body.data;
    expect(status).toMatchObject({ enabled: true, botUsername: "mm_test_bot", linked: true, username: "vinh", notify: true });
    const row = await TelegramAccount.findOne({ where: { userId: user.id } });
    expect(Number(row.chatId)).toBe(chatId);
    expect(row.linkCodeHash).toBeNull();

    // ma da dung -> khong lien ket chat khac duoc
    await text(chatId + 1, `/start ${code}`).expect(200);
    expect(lastText()).toContain("không đúng hoặc đã hết hạn");
    expect(await TelegramAccount.count({ where: { chatId: chatId + 1 } })).toBe(0);
  });

  it("chat chưa liên kết được hướng dẫn; tin trong nhóm bị bỏ qua; update gửi lại chỉ xử lý một lần", async () => {
    await text(777000001, "cafe 45k").expect(200);
    expect(lastText()).toContain("cần được kết nối");

    calls = [];
    await hook({ message: { message_id: 2, chat: { id: -100123, type: "group" }, from: { id: 1 }, text: "/sodu" } }).expect(200);
    expect(calls).toHaveLength(0);

    const { chatId } = await linkedUser();
    calls = [];
    const update = { update_id: 999_999, message: { message_id: 3, chat: { id: chatId, type: "private" }, from: { id: chatId }, text: "/help" } };
    await api().post("/api/telegram/webhook").set("X-Telegram-Bot-Api-Secret-Token", env.TELEGRAM_WEBHOOK_SECRET).send(update).expect(200);
    await api().post("/api/telegram/webhook").set("X-Telegram-Bot-Api-Secret-Token", env.TELEGRAM_WEBHOOK_SECRET).send(update).expect(200);
    expect(sent()).toHaveLength(1);
  });

  it("ngắt liên kết từ web và bằng lệnh /ngat", async () => {
    const a = await linkedUser();
    await api().delete("/api/telegram").set(a.auth).expect(200);
    expect((await api().get("/api/telegram").set(a.auth)).body.data.linked).toBe(false);
    await text(a.chatId, "/sodu").expect(200);
    expect(lastText()).toContain("cần được kết nối");

    const b = await linkedUser();
    await text(b.chatId, "/ngat").expect(200);
    expect((await api().get("/api/telegram").set(b.auth)).body.data.linked).toBe(false);
  });
});

describe("Telegram — nhập nhanh + lệnh", () => {
  it("gõ câu tự nhiên -> thẻ xác nhận có nút; bấm Ghi -> giao dịch vào sổ", async () => {
    const { user, chatId } = await linkedUser();
    const wallet = await createWallet(user.id, { name: "Tiền mặt", balance: 500_000 });
    await text(chatId, "cafe 45k").expect(200);
    const card = sent().at(-1).params;
    expect(card.text).toContain("45.000");
    const okButton = card.reply_markup.inline_keyboard[0][0];
    expect(okButton.callback_data).toMatch(/^ok:\d+$/);

    await hook({ callback_query: { id: "cb1", data: okButton.callback_data, message: { message_id: 9, chat: { id: chatId, type: "private" }, text: "Ghi khoản chi 45.000đ" } } }).expect(200);
    const tx = await Transaction.findOne({ where: { userId: user.id, walletId: wallet.id } });
    expect(Number(tx.amount)).toBe(45_000);
    expect(sent("editMessageText").at(-1).params.text).toContain("Đã ghi vào sổ");
    expect(sent("answerCallbackQuery").at(-1).params.text).toBe("Đã ghi");
  });

  it("không bấm được nút của người khác; Huỷ thì không ghi", async () => {
    const a = await linkedUser();
    const b = await linkedUser();
    await createWallet(a.user.id, { balance: 500_000 });
    await text(a.chatId, "an trua 50k").expect(200);
    const data = sent().at(-1).params.reply_markup.inline_keyboard[0][0].callback_data;
    const actionId = Number(data.split(":")[1]);

    // chat cua B bam nut cua A -> khong tim thay de xuat cua B
    await hook({ callback_query: { id: "cb2", data, message: { message_id: 5, chat: { id: b.chatId, type: "private" }, text: "x" } } }).expect(200);
    expect(await Transaction.count({ where: { userId: a.user.id } })).toBe(0);
    // chat chua lien ket
    await hook({ callback_query: { id: "cb3", data, message: { message_id: 5, chat: { id: 123, type: "private" }, text: "x" } } }).expect(200);
    expect(sent("answerCallbackQuery").at(-1).params.text).toContain("chưa kết nối");

    await hook({ callback_query: { id: "cb4", data: `no:${actionId}`, message: { message_id: 6, chat: { id: a.chatId, type: "private" }, text: "x" } } }).expect(200);
    expect((await AiPendingAction.findByPk(actionId)).status).toBe("cancelled");
    expect(await Transaction.count({ where: { userId: a.user.id } })).toBe(0);
  });

  it("ảnh hoá đơn -> AI đọc -> thẻ xác nhận", async () => {
    const { user, chatId } = await linkedUser();
    await createWallet(user.id, { balance: 1_000_000 });
    await createCategory(user.id, "expense", { name: "Ăn uống" });
    setLlmProviderForTesting(
      createScriptedLlm([
        { text: JSON.stringify({ type: "expense", amount: "185000", currency: "VND", merchant: "Phở Thìn", description: "2 bát phở", transactionDate: today(), categoryName: "Ăn uống", confidence: 0.9 }) },
      ])
    );
    await hook({
      message: { message_id: 7, chat: { id: chatId, type: "private" }, from: { id: chatId }, photo: [{ file_id: "small", file_size: 10 }, { file_id: "big", file_size: 99 }] },
    }).expect(200);
    expect(calls.find((c) => c.method === "getFile").params.file_id).toBe("big");
    const card = sent().at(-1).params;
    expect(card.text).toContain("185.000");
    expect(card.text).toContain("Ảnh hóa đơn");
  });

  it("/sodu, /homnay, /thang, /qr", async () => {
    const { user, auth, chatId } = await linkedUser();
    const wallet = await createWallet(user.id, { name: "VCB", balance: 2_500_000 });
    await api().post("/api/transactions").set(auth).send({ walletId: wallet.id, type: "expense", amount: 30_000, transactionDate: today(), description: "Bánh mì" }).expect(201);

    await text(chatId, "/sodu").expect(200);
    expect(lastText()).toContain("VCB");
    expect(lastText()).toContain("2.470.000đ");
    await text(chatId, "/homnay").expect(200);
    expect(lastText()).toContain("Bánh mì");
    expect(lastText()).toContain("Chi: <b>30.000đ</b>");
    await text(chatId, "/thang").expect(200);
    expect(lastText()).toContain("Tháng này");

    await text(chatId, "/qr 50k").expect(200);
    expect(lastText()).toContain("tài khoản nhận tiền");
    await api().post("/api/bank-accounts").set(auth).send({ bankBin: "970436", accountNumber: "0011000012345" }).expect(201);
    await text(chatId, "/qr 50k tien cafe").expect(200);
    const photo = sent("sendPhoto").at(-1).params;
    expect(Buffer.isBuffer(photo.photo)).toBe(true);
    expect(photo.caption).toContain("50.000đ");
    expect(photo.caption).toContain("tien cafe");

    await text(chatId, "/khongco").expect(200);
    expect(lastText()).toContain("Không hiểu lệnh");
  });
});

describe("Telegram — kênh thông báo", () => {
  it("gửi bản sao thông báo; tắt thì thôi; bị chặn bot thì tự gỡ liên kết", async () => {
    const { user, auth, chatId } = await linkedUser();
    calls = [];
    await createNotification(user.id, { type: "system", title: "Xin chào", message: "Thử <b>HTML</b>", severity: "success" });
    await sleep(20);
    const msg = sent().at(-1).params;
    expect(Number(msg.chat_id)).toBe(chatId);
    expect(msg.text).toBe("🟢 <b>Xin chào</b>\nThử &lt;b&gt;HTML&lt;/b&gt;");

    await api().put("/api/telegram").set(auth).send({ notify: false }).expect(200);
    calls = [];
    await createNotification(user.id, { type: "system", title: "A", message: "B" });
    await sleep(20);
    expect(sent()).toHaveLength(0);

    await api().put("/api/telegram").set(auth).send({ notify: true }).expect(200);
    failWith = new TelegramApiError("Forbidden: bot was blocked by the user", 403);
    await createNotification(user.id, { type: "system", title: "A", message: "B" });
    await sleep(20);
    expect((await TelegramAccount.findOne({ where: { userId: user.id } })).chatId).toBeNull();
  });
});
