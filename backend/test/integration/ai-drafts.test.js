/**
 * Kiem thu tich hop (API + MySQL that): LLM nhan anh, Ban nhap tu giong noi / go nhanh, Ban nhap tu anh hoa don.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/ai-drafts.test.js
 */

import { describe, it, expect, afterAll, afterEach } from "vitest";
import { api, createUser, createWallet, createCategory, today } from "../helpers/factory.js";
import { sequelize, Transaction, StoredFile, AiPendingAction } from "../../src/models/index.js";
import { setLlmProviderForTesting } from "../../src/ai/llm/index.js";
import { createScriptedLlm } from "../helpers/fakeLlm.js";
import { toOpenAiMessages } from "../../src/ai/llm/openai.js";
import { toGeminiContents } from "../../src/ai/llm/gemini.js";

afterAll(() => sequelize.close());
afterEach(() => setLlmProviderForTesting(null));

// PNG 1x1 hop le
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);

describe("LLM nhận ảnh", () => {
  it("OpenAI-compatible: content mảng text + image_url data URI; Gemini: inlineData", () => {
    const msgs = [{ role: "user", content: "đọc hóa đơn", images: [{ mimeType: "image/png", data: "AAAA" }] }];
    const openai = toOpenAiMessages("sys", msgs);
    expect(openai[1].content).toEqual([
      { type: "text", text: "đọc hóa đơn" },
      { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
    ]);
    const gemini = toGeminiContents(msgs);
    expect(gemini[0].parts).toEqual([{ text: "đọc hóa đơn" }, { inlineData: { mimeType: "image/png", data: "AAAA" } }]);
  });
});

describe("Bản nháp từ giọng nói / gõ nhanh", () => {
  it("AI tách câu -> thẻ xác nhận, chưa ghi gì; xác nhận mới tạo giao dịch", async () => {
    const { user, auth } = await createUser();
    const cash = await createWallet(user.id, { name: "Tiền mặt", balance: 1_000_000 });
    const food = await createCategory(user.id, "expense", { name: "Ăn uống" });
    const llm = createScriptedLlm([
      { text: JSON.stringify({ type: "expense", amount: 45000, description: "Ăn trưa", transactionDate: today(), walletId: cash.id, categoryId: food.id, confidence: 0.92 }) },
    ]);
    setLlmProviderForTesting(llm);

    const res = await api().post("/api/ai/drafts/text").set(auth).send({ text: "ăn trưa bốn lăm nghìn tiền mặt" }).expect(200);
    expect(res.body.data.draft).toMatchObject({ amount: 45_000, walletId: cash.id, categoryId: food.id, source: "ai" });
    expect(res.body.data.action).toMatchObject({ kind: "create_transaction", status: "pending" });
    expect(await Transaction.count({ where: { userId: user.id } })).toBe(0);
    // cau noi duoc dua cho LLM nhu du lieu
    expect(llm.calls[0].messages[0].content).toContain("ăn trưa bốn lăm nghìn");

    const confirmed = await api().post(`/api/ai/actions/${res.body.data.action.id}/confirm`).set(auth).expect(200);
    const tx = await Transaction.findByPk(confirmed.body.data.action.result.transactionId);
    expect(tx).toMatchObject({ walletId: cash.id, categoryId: food.id, description: "Ăn trưa" });
    expect(tx.metadata).toMatchObject({ source: "voice" });
  });

  it("chưa cấu hình AI: tách bằng quy tắc (45k, hôm qua)", async () => {
    const { user, auth } = await createUser();
    await createWallet(user.id, { balance: 100_000 });
    const res = await api().post("/api/ai/drafts/text").set(auth).send({ text: "cà phê 45k hôm qua" }).expect(200);
    expect(res.body.data.draft).toMatchObject({ amount: 45_000, type: "expense", source: "rules" });
    expect(res.body.data.draft.transactionDate < today()).toBe(true);
    expect(res.body.data.action.preview.warnings.join(" ")).toContain("Độ tin cậy thấp");
  });

  it("AI trả ví của người khác / ngày tương lai thì không dùng", async () => {
    const { user, auth } = await createUser();
    const other = await createUser();
    const theirs = await createWallet(other.user.id);
    const mine = await createWallet(user.id);
    setLlmProviderForTesting(
      createScriptedLlm([{ text: JSON.stringify({ type: "expense", amount: 10000, walletId: theirs.id, transactionDate: "2999-01-01" }) }])
    );
    const res = await api().post("/api/ai/drafts/text").set(auth).send({ text: "mua nước 10k" }).expect(200);
    expect(res.body.data.draft.walletId).toBe(mine.id);
    expect(res.body.data.draft.transactionDate <= today()).toBe(true);
  });
});

describe("Bản nháp từ ảnh hóa đơn", () => {
  it("đọc ảnh bằng AI -> thẻ xác nhận kèm ảnh; xác nhận tạo giao dịch có ảnh", async () => {
    const { user, auth } = await createUser();
    const wallet = await createWallet(user.id, { balance: 2_000_000 });
    const food = await createCategory(user.id, "expense", { name: "Ăn uống" });
    const llm = createScriptedLlm([
      { text: JSON.stringify({ type: "expense", amount: "185000", currency: "VND", merchant: "Phở Thìn", description: "2 bát phở", transactionDate: today(), categoryName: "Ăn uống", confidence: 0.9 }) },
    ]);
    setLlmProviderForTesting(llm);

    const res = await api()
      .post("/api/ai/drafts/receipt")
      .set(auth)
      .attach("receipt", PNG, { filename: "bill.png", contentType: "image/png" })
      .expect(200);
    expect(llm.calls[0].messages[0].images[0].mimeType).toBe("image/png");
    const { action, draft } = res.body.data;
    expect(draft).toMatchObject({ amount: 185_000, walletId: wallet.id, categoryId: food.id, merchant: "Phở Thìn" });
    expect(action.preview.fields.find((f) => f.label === "Ảnh hóa đơn").value).toBe("Đã đính kèm");

    const confirmed = await api().post(`/api/ai/actions/${action.id}/confirm`).set(auth).expect(200);
    const tx = await Transaction.findByPk(confirmed.body.data.action.result.transactionId);
    expect(tx.receiptUrl).toBe(draft.receiptUrl);
    expect(tx.metadata).toMatchObject({ source: "receipt_ocr" });
  });

  it("không phải ảnh -> 400; không đọc được số tiền -> 422 và không để lại file", async () => {
    const { user, auth } = await createUser();
    await createWallet(user.id);
    setLlmProviderForTesting(createScriptedLlm([{ text: JSON.stringify({ type: "expense", amount: 0 }) }]));
    const before = await StoredFile.count({ where: { userId: user.id } });
    await api().post("/api/ai/drafts/receipt").set(auth).attach("receipt", Buffer.from("not an image at all"), { filename: "x.png", contentType: "image/png" }).expect(400);
    await api().post("/api/ai/drafts/receipt").set(auth).attach("receipt", PNG, { filename: "x.png", contentType: "image/png" }).expect(422);
    expect(await StoredFile.count({ where: { userId: user.id } })).toBe(before);
    expect(await AiPendingAction.count({ where: { userId: user.id } })).toBe(0);
  });

  it("chưa cấu hình AI -> 503 rõ ràng", async () => {
    const { user, auth } = await createUser();
    await createWallet(user.id);
    const res = await api().post("/api/ai/drafts/receipt").set(auth).attach("receipt", PNG, { filename: "x.png", contentType: "image/png" });
    expect(res.status).toBe(503);
  });
});
