/**
 * Kiem thu tich hop (API + MySQL that): AI agent — tool calling, AI agent — hanh dong can xac nhan, AI agent — streaming SSE.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/ai-agent.test.js
 */

import { describe, it, expect, afterAll, afterEach } from "vitest";
import {
  api,
  createUser,
  createWallet,
  createCategory,
  balanceOf,
  parallel,
  today,
} from "../helpers/factory.js";
import { createScriptedLlm, lastToolResult, parseSse } from "../helpers/fakeLlm.js";
import { setLlmProviderForTesting } from "../../src/ai/llm/index.js";
import env from "../../src/config/env.js";
import {
  sequelize,
  Transaction,
  AiChatMessage,
  AiPendingAction,
  FinancialGoal,
} from "../../src/models/index.js";

afterEach(() => setLlmProviderForTesting(null));
afterAll(() => sequelize.close());

const chat = (auth, body) => api().post("/api/ai/chat").set(auth).send({ mode: "advisor", ...body });

const seedSpending = async (userId) => {
  const wallet = await createWallet(userId, { name: "Tiền mặt", balance: 5_000_000 });
  const food = await createCategory(userId, "expense", { name: "Ăn uống" });
  const transport = await createCategory(userId, "expense", { name: "Di chuyển" });
  const d = today();
  await Transaction.bulkCreate([
    { userId, walletId: wallet.id, categoryId: food.id, type: "expense", amount: 45_000, description: "Ăn trưa", transactionDate: d },
    { userId, walletId: wallet.id, categoryId: food.id, type: "expense", amount: 55_000, description: "Ăn tối", transactionDate: d },
    { userId, walletId: wallet.id, categoryId: transport.id, type: "expense", amount: 30_000, description: "Grab", transactionDate: d },
  ]);
  return { wallet, food, transport };
};

describe("AI agent — tool calling", () => {
  it("gọi tool thống kê, trả lời dựa trên kết quả thật và lưu phiên", async () => {
    const { user, auth } = await createUser();
    await seedSpending(user.id);
    let seen;
    const llm = createScriptedLlm([
      { toolCalls: [{ name: "summarize_spending", args: { groupBy: "category" } }] },
      (req) => {
        seen = lastToolResult(req, "summarize_spending");
        return { text: `Bạn đã chi **${seen.grandTotal}đ**, nhiều nhất là ${seen.groups[0].label}.` };
      },
    ]);
    setLlmProviderForTesting(llm);

    const res = await chat(auth, { message: "Tháng này tôi chi gì nhiều nhất?" });
    expect(res.status).toBe(200);
    expect(seen.grandTotal).toBe(130_000);
    expect(seen.groups[0]).toMatchObject({ label: "Ăn uống", total: 100_000, count: 2 });
    expect(res.body.data.answer).toContain("130000");
    expect(res.body.data.toolsUsed).toEqual([{ name: "summarize_spending", ok: true }]);

    // system prompt có danh sách ví/danh mục để model chọn id
    expect(llm.calls[0].system).toContain("Tiền mặt");
    expect(llm.calls[0].system).toContain("Ăn uống");

    const msgs = await AiChatMessage.findAll({ where: { sessionId: res.body.data.sessionId }, order: [["id", "ASC"]] });
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(msgs[1].metadata.toolsUsed[0].name).toBe("summarize_spending");
  });

  it("nhớ ngữ cảnh: lượt sau gửi kèm lịch sử phiên", async () => {
    const { auth } = await createUser();
    const llm = createScriptedLlm([{ text: "Câu trả lời 1" }, { text: "Câu trả lời 2" }]);
    setLlmProviderForTesting(llm);
    const first = await chat(auth, { message: "Câu hỏi 1" });
    await chat(auth, { message: "Câu hỏi 2", sessionId: first.body.data.sessionId });
    const contents = llm.calls[1].messages.map((m) => m.content);
    expect(contents).toEqual(["Câu hỏi 1", "Câu trả lời 1", "Câu hỏi 2"]);
  });

  it("không đọc được dữ liệu của người khác dù truyền walletId của họ", async () => {
    const victim = await createUser();
    const { wallet } = await seedSpending(victim.user.id);
    const attacker = await createUser();
    let result;
    setLlmProviderForTesting(
      createScriptedLlm([
        { toolCalls: [{ name: "search_transactions", args: { walletId: wallet.id } }] },
        (req) => {
          result = lastToolResult(req);
          return { text: "ok" };
        },
      ])
    );
    await chat(attacker.auth, { message: "xem giao dịch" });
    expect(result.matched).toBe(0);
    expect(result.items).toEqual([]);
  });

  it("không dùng được phiên chat của người khác", async () => {
    const a = await createUser();
    const b = await createUser();
    setLlmProviderForTesting(createScriptedLlm([{ text: "hi" }]));
    const s = await chat(a.auth, { message: "xin chào" });
    const res = await chat(b.auth, { message: "đọc trộm", sessionId: s.body.data.sessionId });
    expect(res.status).toBe(404);
  });

  it("tham số tool sai được trả lại cho model để tự sửa", async () => {
    const { auth } = await createUser();
    let err;
    setLlmProviderForTesting(
      createScriptedLlm([
        { toolCalls: [{ name: "summarize_spending", args: { groupBy: "theo-gio" } }] },
        (req) => {
          err = lastToolResult(req);
          return { text: "Xin lỗi, thử lại." };
        },
      ])
    );
    const res = await chat(auth, { message: "thống kê" });
    expect(res.status).toBe(200);
    expect(err.error).toMatch(/Tham số không hợp lệ/);
    expect(res.body.data.toolsUsed[0].ok).toBe(false);
  });

  it("giới hạn số bước: model gọi tool mãi thì bị buộc trả lời", async () => {
    const { auth } = await createUser();
    const llm = createScriptedLlm([
      (req) =>
        req.toolChoice === "none"
          ? { text: "Đây là kết luận." }
          : { toolCalls: [{ name: "get_financial_overview", args: {} }] },
    ]);
    setLlmProviderForTesting(llm);
    const res = await chat(auth, { message: "phân tích" });
    expect(res.status).toBe(200);
    expect(llm.calls).toHaveLength(env.AI_MAX_STEPS + 1);
    expect(llm.calls.at(-1).toolChoice).toBe("none");
    expect(res.body.data.answer).toBe("Đây là kết luận.");
  });

  it("vượt hạn mức lượt hỏi/ngày -> 429", async () => {
    const { auth } = await createUser();
    setLlmProviderForTesting(createScriptedLlm([{ text: "ok" }]));
    const original = env.AI_DAILY_MESSAGE_LIMIT;
    env.AI_DAILY_MESSAGE_LIMIT = 2;
    try {
      expect((await chat(auth, { message: "1" })).status).toBe(200);
      expect((await chat(auth, { message: "2" })).status).toBe(200);
      expect((await chat(auth, { message: "3" })).status).toBe(429);
      const status = await api().get("/api/ai/status").set(auth);
      expect(status.body.data).toMatchObject({ enabled: true, usedToday: 2, dailyLimit: 2 });
    } finally {
      env.AI_DAILY_MESSAGE_LIMIT = original;
    }
  });
});

describe("AI agent — hành động cần xác nhận", () => {
  const proposeExpense = async (userId, auth, walletId, amount = 45_000, extra = {}) => {
    setLlmProviderForTesting(
      createScriptedLlm([
        { toolCalls: [{ name: "propose_transaction", args: { type: "expense", amount, walletId, description: "Ăn trưa", ...extra } }] },
        { text: "Mình đã soạn giao dịch, bạn bấm Xác nhận nhé." },
      ])
    );
    const res = await chat(auth, { message: `ăn trưa ${amount}` });
    expect(res.status).toBe(200);
    return res.body.data.actions[0];
  };

  it("AI chỉ đề xuất — số dư chỉ đổi sau khi người dùng xác nhận", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 100_000 });
    const action = await proposeExpense(user.id, auth, w.id);

    expect(action).toMatchObject({ kind: "create_transaction", status: "pending" });
    expect(action.preview.fields.find((f) => f.label === "Ví").value).toBe(w.name);
    expect(await balanceOf(w.id)).toBe(100_000);
    expect(await Transaction.count({ where: { userId: user.id } })).toBe(0);

    const ok = await api().post(`/api/ai/actions/${action.id}/confirm`).set(auth);
    expect(ok.status).toBe(200);
    expect(ok.body.data.action.status).toBe("executed");
    expect(await balanceOf(w.id)).toBe(55_000);
    const tx = await Transaction.findByPk(ok.body.data.action.result.transactionId);
    expect(tx.metadata.source).toBe("ai_agent");

    // xác nhận lại -> 409, không trừ tiền lần 2
    expect((await api().post(`/api/ai/actions/${action.id}/confirm`).set(auth)).status).toBe(409);
    expect(await balanceOf(w.id)).toBe(55_000);
  });

  it("bấm xác nhận đồng thời chỉ thực thi 1 lần", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 1_000_000 });
    const action = await proposeExpense(user.id, auth, w.id, 200_000);
    const results = await parallel(6, () => api().post(`/api/ai/actions/${action.id}/confirm`).set(auth));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(5);
    expect(await balanceOf(w.id)).toBe(800_000);
  });

  it("người khác không xác nhận/hủy được đề xuất", async () => {
    const owner = await createUser();
    const other = await createUser();
    const w = await createWallet(owner.user.id, { balance: 100_000 });
    const action = await proposeExpense(owner.user.id, owner.auth, w.id);
    expect((await api().post(`/api/ai/actions/${action.id}/confirm`).set(other.auth)).status).toBe(404);
    expect((await api().post(`/api/ai/actions/${action.id}/cancel`).set(other.auth)).status).toBe(404);
    expect(await balanceOf(w.id)).toBe(100_000);
  });

  it("không đủ số dư: báo lỗi, đề xuất vẫn chờ để thử lại sau", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 10_000 });
    const action = await proposeExpense(user.id, auth, w.id, 45_000);
    expect(action.preview.warnings[0]).toMatch(/không đủ/);

    const fail = await api().post(`/api/ai/actions/${action.id}/confirm`).set(auth);
    expect(fail.status).toBe(400);
    const row = await AiPendingAction.findByPk(action.id);
    expect(row.status).toBe("pending");
    expect(row.error).toMatch(/Số dư không đủ/);

    await w.update({ balance: 100_000 });
    expect((await api().post(`/api/ai/actions/${action.id}/confirm`).set(auth)).status).toBe(200);
    expect(await balanceOf(w.id)).toBe(55_000);
  });

  it("hủy và hết hạn", async () => {
    const { user, auth } = await createUser();
    const w = await createWallet(user.id, { balance: 100_000 });
    const a1 = await proposeExpense(user.id, auth, w.id);
    const cancel = await api().post(`/api/ai/actions/${a1.id}/cancel`).set(auth);
    expect(cancel.body.data.action.status).toBe("cancelled");
    expect((await api().post(`/api/ai/actions/${a1.id}/confirm`).set(auth)).status).toBe(409);

    const a2 = await proposeExpense(user.id, auth, w.id);
    await AiPendingAction.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { id: a2.id } });
    expect((await api().post(`/api/ai/actions/${a2.id}/confirm`).set(auth)).status).toBe(410);
    expect(await balanceOf(w.id)).toBe(100_000);
  });

  it("model chọn ví của người khác -> tool từ chối, không tạo đề xuất", async () => {
    const owner = await createUser();
    const victimWallet = await createWallet((await createUser()).user.id, { balance: 9_999_999 });
    let toolOut;
    setLlmProviderForTesting(
      createScriptedLlm([
        { toolCalls: [{ name: "propose_transaction", args: { type: "expense", amount: 1000, walletId: victimWallet.id } }] },
        (req) => {
          toolOut = lastToolResult(req);
          return { text: "Không tìm thấy ví." };
        },
      ])
    );
    const res = await chat(owner.auth, { message: "chi 1000" });
    expect(toolOut.error).toMatch(/không tồn tại hoặc không thuộc/);
    expect(res.body.data.actions).toEqual([]);
  });

  it("chuyển ví, nạp mục tiêu, trả nợ qua đề xuất", async () => {
    const { user, auth } = await createUser();
    const a = await createWallet(user.id, { balance: 1_000_000 });
    const b = await createWallet(user.id);
    const goal = await FinancialGoal.create({ userId: user.id, name: "Laptop", targetAmount: 500_000, startDate: today() });
    setLlmProviderForTesting(
      createScriptedLlm([
        {
          toolCalls: [
            { name: "propose_transfer", args: { fromWalletId: a.id, toWalletId: b.id, amount: 300_000 } },
            { name: "propose_goal_contribution", args: { goalId: goal.id, amount: 100_000 } },
          ],
        },
        { text: "Đã soạn 2 đề xuất." },
      ])
    );
    const res = await chat(auth, { message: "chuyển 300k sang ví B và nạp 100k cho laptop" });
    const [transfer, contribution] = res.body.data.actions;
    expect(transfer.kind).toBe("transfer");
    expect(contribution.kind).toBe("goal_contribution");

    await api().post(`/api/ai/actions/${transfer.id}/confirm`).set(auth).expect(200);
    await api().post(`/api/ai/actions/${contribution.id}/confirm`).set(auth).expect(200);
    expect(await balanceOf(a.id)).toBe(700_000);
    expect(await balanceOf(b.id)).toBe(300_000);
    await goal.reload();
    expect(Number(goal.currentAmount)).toBe(100_000);

    const pending = await api().get("/api/ai/actions?status=pending").set(auth);
    expect(pending.body.data.items).toHaveLength(0);
    const detail = await api().get(`/api/ai/sessions/${res.body.data.sessionId}`).set(auth);
    expect(detail.body.data.actions.map((x) => x.status)).toEqual(["executed", "executed"]);
  });
});

describe("AI agent — streaming SSE", () => {
  it("stream đủ chuỗi sự kiện session → tool → text → done", async () => {
    const { user, auth } = await createUser();
    await seedSpending(user.id);
    setLlmProviderForTesting(
      createScriptedLlm([
        { toolCalls: [{ name: "get_financial_overview", args: {} }] },
        { text: "Tổng số dư của bạn là 5.000.000đ, mọi thứ ổn." },
      ])
    );
    const res = await api()
      .post("/api/ai/chat/stream")
      .set(auth)
      .send({ message: "tổng quan", mode: "advisor" })
      .buffer(true)
      .parse((r, cb) => {
        let data = "";
        r.on("data", (c) => (data += c));
        r.on("end", () => cb(null, data));
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/event-stream/);
    const events = parseSse(res.body);
    const types = events.map((e) => e.type);
    expect(types[0]).toBe("session");
    expect(types.indexOf("tool_start")).toBeLessThan(types.indexOf("tool_end"));
    expect(types.indexOf("tool_end")).toBeLessThan(types.indexOf("text"));
    expect(types.at(-1)).toBe("done");
    const streamed = events.filter((e) => e.type === "text").map((e) => e.delta).join("");
    expect(streamed).toBe("Tổng số dư của bạn là 5.000.000đ, mọi thứ ổn.");
    expect(events.at(-1).answer).toBe(streamed);
  });

  it("lỗi được gửi thành sự kiện error", async () => {
    const { auth } = await createUser();
    setLlmProviderForTesting({
      name: "boom",
      model: "boom",
      generate: async () => {
        const { LlmError } = await import("../../src/ai/llm/errors.js");
        throw new LlmError("Gemini quá tải", 429);
      },
    });
    const res = await api()
      .post("/api/ai/chat/stream")
      .set(auth)
      .send({ message: "hi" })
      .buffer(true)
      .parse((r, cb) => {
        let data = "";
        r.on("data", (c) => (data += c));
        r.on("end", () => cb(null, data));
      });
    const last = parseSse(res.body).at(-1);
    expect(last).toMatchObject({ type: "error", status: 429, message: "Gemini quá tải" });
  });
});
