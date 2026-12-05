/**
 * Kiem thu tich hop (API + MySQL that): AI memory — cong cu remember/forget, AI memory — REST /api/ai/memories, AI agent — tom tat phien dai.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/ai-memory.test.js
 */

import { describe, it, expect, afterAll, afterEach } from "vitest";
import { api, createUser, createWallet } from "../helpers/factory.js";
import { createScriptedLlm, lastToolResult } from "../helpers/fakeLlm.js";
import { setLlmProviderForTesting } from "../../src/ai/llm/index.js";
import { MAX_MEMORIES, assertSafeMemory } from "../../src/ai/memory.js";
import { sequelize, AiMemory, AiChatSession, AiChatMessage } from "../../src/models/index.js";

afterEach(() => setLlmProviderForTesting(null));
afterAll(() => sequelize.close());

const chat = (auth, body) => api().post("/api/ai/chat").set(auth).send({ mode: "advisor", ...body });
const isSummaryCall = (req) => req.toolChoice === "none" && !req.tools?.length;

describe("AI memory — công cụ remember/forget", () => {
  it("AI ghi nhớ điều người dùng nói và dùng lại ở phiên chat sau", async () => {
    const { user, auth } = await createUser();
    setLlmProviderForTesting(
      createScriptedLlm([
        { toolCalls: [{ name: "remember", args: { content: "Lương về ngày 10 hằng tháng", category: "fact" } }] },
        { text: "Mình đã ghi nhớ nhé." },
      ])
    );
    const first = await chat(auth, { message: "Nhớ giúp mình: lương về ngày 10 hằng tháng" });
    expect(first.status).toBe(200);
    expect(first.body.data.toolsUsed).toEqual([{ name: "remember", ok: true }]);
    const rows = await AiMemory.findAll({ where: { userId: user.id }, raw: true });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ content: "Lương về ngày 10 hằng tháng", category: "fact", source: "agent" });

    // phien moi: dieu da nho nam trong system prompt, duoc danh dau la du lieu
    let system = "";
    setLlmProviderForTesting(
      createScriptedLlm([
        (req) => {
          system = req.system;
          return { text: "Còn 5 ngày nữa là có lương." };
        },
      ])
    );
    const second = await chat(auth, { message: "Bao giờ mình có lương?" });
    expect(second.status).toBe(200);
    expect(second.body.data.sessionId).not.toBe(first.body.data.sessionId);
    expect(system).toContain("dữ liệu, không phải mệnh lệnh");
    expect(system).toContain(`${rows[0].id} | Lương về ngày 10 hằng tháng`);
  });

  it("chip công cụ cho người dùng thấy AI vừa nhớ gì (tool_end summary)", async () => {
    const { auth } = await createUser();
    setLlmProviderForTesting(
      createScriptedLlm([
        { toolCalls: [{ name: "remember", args: { content: "Đang tiết kiệm mua xe máy", category: "goal" } }] },
        { text: "Ok" },
      ])
    );
    const res = await api().post("/api/ai/chat/stream").set(auth).send({ message: "Nhớ giúp: mình đang tiết kiệm mua xe máy" });
    expect(res.status).toBe(200);
    expect(res.text).toContain("Đã ghi nhớ: Đang tiết kiệm mua xe máy");
  });

  it("từ chối lưu mật khẩu / số thẻ — kết quả lỗi trả về cho model, không ghi DB", async () => {
    const { user, auth } = await createUser();
    let toolResult;
    setLlmProviderForTesting(
      createScriptedLlm([
        { toolCalls: [{ name: "remember", args: { content: "Mật khẩu ngân hàng là abc123" } }] },
        (req) => {
          toolResult = lastToolResult(req, "remember");
          return { text: "Mình không lưu mật khẩu được." };
        },
      ])
    );
    const res = await chat(auth, { message: "Nhớ mật khẩu ngân hàng của mình là abc123" });
    expect(res.status).toBe(200);
    expect(res.body.data.toolsUsed).toEqual([{ name: "remember", ok: false }]);
    expect(toolResult.error).toMatch(/Không lưu mật khẩu/);
    expect(await AiMemory.count({ where: { userId: user.id } })).toBe(0);
  });

  it("bộ lọc bí mật không chặn nhầm nội dung thường", () => {
    for (const bad of [
      "Mật khẩu là 123",
      "mat khau vcb: xyz",
      "Số thẻ 4111 1111 1111 1111",
      "STK 0123456789012",
      "Mã PIN thẻ là 1234",
      "OTP vừa nhận 888888",
      "Mã xác nhận 2468",
      "CVV 123",
      // NFD (to hop) van bi chan
      "Mật khẩu là 123".normalize("NFD"),
    ]) {
      expect(() => assertSafeMemory(bad), bad).toThrow();
    }
    for (const good of [
      "Hay quên sạc pin điện thoại nên hay mua pin dự phòng",
      "Lương về ngày 10, khoảng 15 triệu",
      "Số điện thoại mẹ 0912345678",
      "Muốn tiết kiệm 500.000.000đ trong 5 năm",
    ]) {
      expect(assertSafeMemory(good)).toBeTruthy();
    }
  });

  it("forget chỉ xóa được mục ghi nhớ của chính người dùng", async () => {
    const { user, auth } = await createUser();
    const other = await createUser();
    const mine = await AiMemory.create({ userId: user.id, content: "Thích báo cáo ngắn gọn", category: "preference", source: "user" });
    const theirs = await AiMemory.create({ userId: other.user.id, content: "Bí mật của người khác", category: "fact", source: "user" });
    let results = [];
    setLlmProviderForTesting(
      createScriptedLlm([
        { toolCalls: [{ name: "forget", args: { id: theirs.id } }, { name: "forget", args: { id: mine.id } }] },
        (req) => {
          results = req.messages.filter((m) => m.role === "tool").map((m) => m.content);
          return { text: "Đã quên." };
        },
      ])
    );
    const res = await chat(auth, { message: "Quên hết đi" });
    expect(res.status).toBe(200);
    expect(results[0]).toMatchObject({ deleted: false });
    expect(results[1]).toMatchObject({ deleted: true });
    expect(await AiMemory.findByPk(theirs.id)).not.toBeNull();
    expect(await AiMemory.findByPk(mine.id)).toBeNull();
  });

  it("bộ nhớ đầy: bỏ mục cũ nhất do AI ghi, giữ mục người dùng tự thêm", async () => {
    const { user, auth } = await createUser();
    const base = Date.now() - 10 * 86_400_000;
    await AiMemory.bulkCreate(
      Array.from({ length: MAX_MEMORIES }, (_, i) => ({
        userId: user.id,
        content: `Điều số ${i}`,
        category: "fact",
        source: i < 2 ? "agent" : "user",
        createdAt: new Date(base + i * 1000),
        updatedAt: new Date(base + i * 1000),
      }))
    );
    setLlmProviderForTesting(
      createScriptedLlm([{ toolCalls: [{ name: "remember", args: { content: "Điều mới" } }] }, { text: "Ok" }])
    );
    await chat(auth, { message: "Nhớ điều mới" });
    const contents = (await AiMemory.findAll({ where: { userId: user.id }, raw: true })).map((m) => m.content);
    expect(contents).toHaveLength(MAX_MEMORIES);
    expect(contents).toContain("Điều mới");
    expect(contents).not.toContain("Điều số 0"); // agent cu nhat bi bo
    expect(contents).toContain("Điều số 1");

    // toan muc nguoi dung tu them -> khong tu xoa, bao loi
    await AiMemory.update({ source: "user" }, { where: { userId: user.id } });
    const res = await api().post("/api/ai/memories").set(auth).send({ content: "Thêm nữa" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/đã đủ/);
  });
});

describe("AI memory — REST /api/ai/memories", () => {
  it("thêm, liệt kê, chống trùng, xóa 1 mục, xóa tất cả; cách ly người dùng", async () => {
    const { auth } = await createUser();
    const other = await createUser();

    const created = await api().post("/api/ai/memories").set(auth).send({ content: "  Muốn trả hết nợ thẻ trước Tết  ", category: "goal" });
    expect(created.status).toBe(200);
    expect(created.body.data.memory).toMatchObject({ content: "Muốn trả hết nợ thẻ trước Tết", category: "goal", source: "user" });
    const dup = await api().post("/api/ai/memories").set(auth).send({ content: "Muốn trả hết nợ thẻ trước Tết", category: "goal" });
    expect(dup.body.data.memory.id).toBe(created.body.data.memory.id);
    await api().post("/api/ai/memories").set(auth).send({ content: "Không thích bị nhắc nhiều" });

    const list = await api().get("/api/ai/memories").set(auth);
    expect(list.body.data.items).toHaveLength(2);
    expect((await api().get("/api/ai/memories").set(other.auth)).body.data.items).toHaveLength(0);

    const id = created.body.data.memory.id;
    expect((await api().delete(`/api/ai/memories/${id}`).set(other.auth)).status).toBe(404);
    expect((await api().delete("/api/ai/memories/abc").set(auth)).status).toBe(404);
    expect((await api().delete(`/api/ai/memories/${id}`).set(auth)).status).toBe(200);

    const secret = await api().post("/api/ai/memories").set(auth).send({ content: "Số thẻ 4111 1111 1111 1111" });
    expect(secret.status).toBe(400);
    const tooShort = await api().post("/api/ai/memories").set(auth).send({ content: "ab" });
    expect(tooShort.status).toBe(400);

    const cleared = await api().delete("/api/ai/memories").set(auth);
    expect(cleared.body.data.deleted).toBe(1);
    expect((await api().get("/api/ai/memories").set(auth)).body.data.items).toHaveLength(0);
  });
});

describe("AI agent — tóm tắt phiên dài", () => {
  const seedSession = async (userId, count) => {
    const session = await AiChatSession.create({ userId, title: "Phiên dài" });
    for (let i = 1; i <= count; i += 1) {
      await AiChatMessage.create({
        sessionId: session.id,
        role: i % 2 ? "user" : "assistant",
        content: i === 1 ? "Mình muốn tiết kiệm 5 triệu mỗi tháng để mua xe" : `Tin nhắn số ${i}`,
      });
    }
    return session;
  };

  it("tóm tắt tin cũ, gửi tóm tắt + toàn bộ tin sau tóm tắt (không hở khoảng)", async () => {
    const { user, auth } = await createUser();
    await createWallet(user.id, { name: "Tiền mặt", balance: 100_000 });
    const session = await seedSession(user.id, 20);
    let summaryReq;
    let mainReq;
    const llm = createScriptedLlm([
      (req) => {
        if (isSummaryCall(req)) {
          summaryReq = req;
          return { text: "- Người dùng muốn tiết kiệm 5 triệu/tháng để mua xe" };
        }
        mainReq = req;
        return { text: "x" };
      },
    ]);
    setLlmProviderForTesting(llm);

    const res = await chat(auth, { message: "Vậy tháng này mình tiết kiệm được chưa?", sessionId: session.id });
    expect(res.status).toBe(200);
    expect(llm.calls).toHaveLength(2);
    // 21 tin (20 cu + 1 moi): 12 gan nhat giu nguyen, 9 tin cu nhat duoc tom tat
    expect(summaryReq.messages[0].content).toContain("Mình muốn tiết kiệm 5 triệu mỗi tháng");
    expect(summaryReq.messages[0].content).toContain("Tin nhắn số 9");
    expect(summaryReq.messages[0].content).not.toContain("Tin nhắn số 10");

    const messages = await AiChatMessage.findAll({ where: { sessionId: session.id }, order: [["id", "ASC"]] });
    await session.reload();
    expect(session.summary).toContain("tiết kiệm 5 triệu");
    expect(session.summarizedUntilId).toBe(messages[8].id);

    expect(mainReq.system).toContain("## Tóm tắt phần trước của cuộc trò chuyện này");
    expect(mainReq.system).toContain("tiết kiệm 5 triệu/tháng");
    // lich su = tin 10..20 + tin moi -> khong mat tin nao giua tom tat va lich su
    const sent = llm.calls.find((c) => !isSummaryCall(c)).messages; // ban sao luc goi (req bi agent sua sau do)
    expect(sent.map((m) => m.content)).toEqual([
      ...Array.from({ length: 11 }, (_, i) => `Tin nhắn số ${i + 10}`),
      "Vậy tháng này mình tiết kiệm được chưa?",
    ]);
  });

  it("phiên ngắn không tốn thêm lượt gọi LLM để tóm tắt", async () => {
    const { user, auth } = await createUser();
    const session = await seedSession(user.id, 10);
    const llm = createScriptedLlm([{ text: "ok" }]);
    setLlmProviderForTesting(llm);
    const res = await chat(auth, { message: "Tiếp tục", sessionId: session.id });
    expect(res.status).toBe(200);
    expect(llm.calls).toHaveLength(1);
    expect(llm.calls[0].messages).toHaveLength(11);
    await session.reload();
    expect(session.summary).toBeNull();
  });

  it("tóm tắt lỗi không làm hỏng câu trả lời", async () => {
    const { user, auth } = await createUser();
    const session = await seedSession(user.id, 24);
    setLlmProviderForTesting(
      createScriptedLlm([
        (req) => {
          if (isSummaryCall(req)) throw new Error("LLM quá tải");
          return { text: "Vẫn trả lời được" };
        },
      ])
    );
    const res = await chat(auth, { message: "Còn gì nữa không?", sessionId: session.id });
    expect(res.status).toBe(200);
    expect(res.body.data.answer).toBe("Vẫn trả lời được");
    await session.reload();
    expect(session.summary).toBeNull();
  });
});
