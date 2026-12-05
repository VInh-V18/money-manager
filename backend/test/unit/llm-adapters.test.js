/**
 * Kiem thu don vi (unit, ham thuan; bo test van can DB vi global-setup tao schema): Gemini adapter, OpenAI-compatible adapter (OpenAI / Ollama / OpenRouter).
 */

import { describe, it, expect, vi } from "vitest";
import { createGeminiProvider, toGeminiContents } from "../../src/ai/llm/gemini.js";
import { createOpenAiProvider } from "../../src/ai/llm/openai.js";

const sseResponse = (chunks, status = 200) => {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
  });
  return new Response(body, { status, headers: { "Content-Type": "text/event-stream" } });
};
const jsonResponse = (obj, status) => new Response(JSON.stringify(obj), { status });
const data = (obj) => `data: ${JSON.stringify(obj)}\n\n`;

describe("Gemini adapter", () => {
  it("map lịch sử: gom functionResponse liên tiếp, giữ nguyên raw parts (thoughtSignature)", () => {
    const contents = toGeminiContents([
      { role: "user", content: "hi" },
      {
        role: "assistant",
        content: "",
        toolCalls: [{ id: "1", name: "a", args: {} }, { id: "2", name: "b", args: {} }],
        raw: [{ functionCall: { name: "a", args: {} }, thoughtSignature: "sig" }, { functionCall: { name: "b", args: {} } }],
      },
      { role: "tool", toolCallId: "1", name: "a", content: { x: 1 } },
      { role: "tool", toolCallId: "2", name: "b", content: { y: 2 } },
    ]);
    expect(contents).toHaveLength(3);
    expect(contents[1].role).toBe("model");
    expect(contents[1].parts[0].thoughtSignature).toBe("sig");
    expect(contents[2].parts.map((p) => p.functionResponse.name)).toEqual(["a", "b"]);
  });

  it("stream text + function call, bỏ qua phần 'thought'", async () => {
    const fetchImpl = vi.fn(async () =>
      sseResponse([
        data({ candidates: [{ content: { parts: [{ text: "suy nghĩ", thought: true }] } }] }),
        data({ candidates: [{ content: { parts: [{ text: "Để mình " }] } }] }),
        // chia nho 1 event qua 2 chunk mang
        'data: {"candidates":[{"content":{"parts":[{"text":"xem."},{"functionCall":{"name":"get_budgets","args":{}},"thoughtSignature":"abc"}]}}],',
        '"usageMetadata":{"promptTokenCount":100,"candidatesTokenCount":20}}\n\n',
      ])
    );
    const deltas = [];
    const llm = createGeminiProvider({ apiKey: "k", model: "gemini-test", fetchImpl });
    const out = await llm.generate({
      system: "SYS",
      messages: [{ role: "user", content: "ngân sách?" }],
      tools: [{ name: "get_budgets", description: "d", parameters: { type: "object", properties: {} } }],
      onTextDelta: (d) => deltas.push(d),
    });
    expect(deltas.join("")).toBe("Để mình xem.");
    expect(out.toolCalls).toMatchObject([{ name: "get_budgets", args: {} }]);
    expect(out.raw.find((p) => p.functionCall).thoughtSignature).toBe("abc");
    expect(out.usage).toEqual({ inputTokens: 100, outputTokens: 20 });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toContain("gemini-test:streamGenerateContent?alt=sse");
    const body = JSON.parse(init.body);
    expect(body.systemInstruction.parts[0].text).toBe("SYS");
    expect(body.tools[0].functionDeclarations[0].name).toBe("get_budgets");
    expect(init.headers["x-goog-api-key"]).toBe("k");
  });

  it("503 -> thử lại rồi chuyển model dự phòng", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: { message: "overloaded" } }, 503))
      .mockResolvedValueOnce(jsonResponse({ error: { message: "overloaded" } }, 503))
      .mockResolvedValueOnce(sseResponse([data({ candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }] })]));
    const llm = createGeminiProvider({ apiKey: "k", model: "main", fallbackModels: ["backup"], fetchImpl });
    const out = await llm.generate({ messages: [{ role: "user", content: "x" }] });
    expect(out.text).toBe("ok");
    expect(out.model).toBe("backup");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  }, 10_000);

  it("lỗi 400 không retry", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: { message: "API key not valid" } }, 400));
    const llm = createGeminiProvider({ apiKey: "bad", model: "m", fallbackModels: ["m2"], fetchImpl });
    await expect(llm.generate({ messages: [{ role: "user", content: "x" }] })).rejects.toThrow("API key not valid");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("OpenAI-compatible adapter (OpenAI / Ollama / OpenRouter)", () => {
  it("ghép tool_calls bị chia nhỏ qua nhiều delta", async () => {
    const fetchImpl = vi.fn(async () =>
      sseResponse([
        data({ choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "search_trans", arguments: '{"key' } }] } }] }),
        data({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "actions", arguments: 'word":"grab"}' } }] } }] }),
        data({ choices: [{ delta: { content: "Đang tìm" } }] }),
        data({ choices: [], usage: { prompt_tokens: 50, completion_tokens: 7 } }),
        "data: [DONE]\n\n",
      ])
    );
    const deltas = [];
    const llm = createOpenAiProvider({ baseUrl: "http://localhost:11434/v1/", model: "qwen2.5", fetchImpl });
    const out = await llm.generate({
      system: "SYS",
      messages: [
        { role: "user", content: "grab" },
        { role: "assistant", content: "", toolCalls: [{ id: "c0", name: "get_budgets", args: {} }] },
        { role: "tool", toolCallId: "c0", name: "get_budgets", content: { budgets: [] } },
      ],
      tools: [{ name: "search_transactions", description: "d", parameters: { type: "object", properties: {} } }],
      onTextDelta: (d) => deltas.push(d),
    });
    expect(out.toolCalls).toEqual([{ id: "call_1", name: "search_transactions", args: { keyword: "grab" } }]);
    expect(deltas.join("")).toBe("Đang tìm");
    expect(out.usage).toEqual({ inputTokens: 50, outputTokens: 7 });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("http://localhost:11434/v1/chat/completions");
    const body = JSON.parse(init.body);
    expect(body.messages[0]).toEqual({ role: "system", content: "SYS" });
    expect(body.messages[2].tool_calls[0].function.name).toBe("get_budgets");
    expect(body.messages[3]).toMatchObject({ role: "tool", tool_call_id: "c0" });
    expect(init.headers.Authorization).toBeUndefined(); // Ollama không cần key
  });
});
