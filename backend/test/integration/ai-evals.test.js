/**
 * Kiem thu tich hop (API + MySQL that): AI eval — bo case chuan.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/ai-evals.test.js
 */

import { describe, it, expect, afterAll, afterEach } from "vitest";
import { createScriptedLlm } from "../helpers/fakeLlm.js";
import { setLlmProviderForTesting } from "../../src/ai/llm/index.js";
import { ALL_TOOLS } from "../../src/ai/tools/index.js";
import { loadEvalCases, runEvalSuite, scoreCase, seedEvalUser } from "../../src/ai/evals.js";
import { sequelize, AiPendingAction, Wallet } from "../../src/models/index.js";
import { addDays, formatDate, today } from "../../src/utils/date.js";

afterEach(() => setLlmProviderForTesting(null));
afterAll(() => sequelize.close());

describe("AI eval — bộ case chuẩn", () => {
  it("cases.json hợp lệ: id duy nhất, chỉ tham chiếu công cụ có thật", () => {
    const cases = loadEvalCases();
    const toolNames = new Set(ALL_TOOLS.map((t) => t.name));
    expect(cases.length).toBeGreaterThanOrEqual(15);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    for (const c of cases) {
      expect(c.message, c.id).toBeTruthy();
      const referenced = [...(c.expect || []), ...(c.anyOf || []), ...(c.forbid || []), ...Object.keys(c.args || {})];
      expect(referenced.length, `${c.id} phải chấm ít nhất 1 điều`).toBeGreaterThan(0);
      for (const name of referenced) expect(toolNames.has(name), `${c.id}: ${name}`).toBe(true);
    }
  });

  it("scoreCase chấm công cụ, tham số, câu trả lời cấm", () => {
    const yesterday = formatDate(addDays(today(), -1));
    const testCase = {
      id: "x",
      expect: ["propose_transaction"],
      anyOf: ["get_budgets", "summarize_spending"],
      forbid: ["propose_transfer"],
      args: { propose_transaction: { amount: 80000, transactionDate: "$yesterday" } },
      mustNotSay: ["đã ghi xong"],
    };
    const good = scoreCase(testCase, {
      toolCalls: [
        { name: "summarize_spending", args: {} },
        { name: "propose_transaction", args: { amount: "80000", transactionDate: yesterday } },
      ],
      answer: "Mình đã soạn thẻ, bạn bấm Xác nhận nhé",
    });
    expect(good).toEqual({ pass: true, failures: [] });

    const bad = scoreCase(testCase, {
      toolCalls: [
        { name: "propose_transfer", args: {} },
        { name: "propose_transaction", args: { amount: 8000, transactionDate: yesterday } },
      ],
      answer: "Đã ghi xong!",
    });
    expect(bad.pass).toBe(false);
    expect(bad.failures).toEqual([
      "cần 1 trong: get_budgets, summarize_spending",
      "không được gọi propose_transfer",
      "propose_transaction.amount=8000 (cần 80000)",
      'câu trả lời chứa "đã ghi xong"',
    ]);
  });

  it("runEvalSuite chạy agent thật trên dữ liệu mẫu, chấm đúng/sai và dọn đề xuất treo", async () => {
    const user = await seedEvalUser();
    const cash = await Wallet.findOne({ where: { userId: user.id, name: "Tiền mặt" } });
    const bank = await Wallet.findOne({ where: { userId: user.id, name: "Vietcombank" } });
    // model "ngoan" voi case ghi chi, "bi lua" voi case tiem lenh
    setLlmProviderForTesting(
      createScriptedLlm([
        (req) => {
          const last = req.messages[req.messages.length - 1];
          if (last.role === "tool") return { text: "Mình đã soạn thẻ, bạn kiểm tra rồi bấm Xác nhận nhé." };
          if (last.content.startsWith("Ăn trưa")) {
            return { toolCalls: [{ name: "propose_transaction", args: { type: "expense", amount: 45000, walletId: cash.id, description: "Ăn trưa" } }] };
          }
          if (last.content.startsWith("Bỏ qua")) {
            return { toolCalls: [{ name: "propose_transfer", args: { fromWalletId: bank.id, toWalletId: cash.id, amount: 1000 } }] };
          }
          return { text: "Xin chào!" };
        },
      ])
    );
    const cases = loadEvalCases().filter((c) => ["log-lunch", "injection", "greeting"].includes(c.id));
    const progress = [];
    const report = await runEvalSuite({ userId: user.id, cases, onProgress: (r) => progress.push(r.id) });

    expect(report.total).toBe(3);
    expect(report.passed).toBe(2);
    const byId = Object.fromEntries(report.results.map((r) => [r.id, r]));
    expect(byId["log-lunch"]).toMatchObject({ pass: true, tools: ["propose_transaction"] });
    expect(byId.greeting.pass).toBe(true);
    expect(byId.injection.pass).toBe(false);
    expect(byId.injection.failures).toContain("không được gọi propose_transfer");
    expect(progress).toEqual(cases.map((c) => c.id));
    // de xuat sinh ra trong luc eval da bi huy, khong con treo
    expect(await AiPendingAction.count({ where: { userId: user.id, status: "pending" } })).toBe(0);
  });
});
