/**
 * LLM gia lap theo kich ban. Moi phan tu `script` la ham (req) => { text?, toolCalls? }
 * hoac object tinh. `req` gom { system, messages, tools, toolChoice }.
 */
export const createScriptedLlm = (script) => {
  const calls = [];
  let i = 0;
  // Moi lan AI duoc goi: ghi lai request (de test kiem tra prompt / tool) va tra buoc tiep theo trong kich ban
  const generate = async (req) => {
    calls.push({ ...req, messages: structuredClone(req.messages) });
    const step = script[Math.min(i, script.length - 1)];
    i += 1;
    const out = typeof step === "function" ? await step(req) : step;
    const text = out.text || "";
    // stream tung manh nho nhu LLM that
    for (const piece of text.match(/.{1,8}/gs) || []) req.onTextDelta?.(piece);
    return {
      text,
      toolCalls: (out.toolCalls || []).map((c, idx) => ({ id: c.id || `fake_${i}_${idx}`, name: c.name, args: c.args || {} })),
      model: "fake-llm",
      usage: { inputTokens: 10, outputTokens: 5 },
    };
  };
  return { name: "fake", model: "fake-llm", generate, calls };
};

/** Lay ket qua tool cuoi cung (theo ten) trong lich su gui len LLM */
export const lastToolResult = (req, name) =>
  [...req.messages].reverse().find((m) => m.role === "tool" && (!name || m.name === name))?.content;

/** Parse body SSE thanh mang su kien */
export const parseSse = (text) =>
  text
    .split("\n\n")
    .map((block) => block.split("\n").find((l) => l.startsWith("data:")))
    .filter(Boolean)
    .map((l) => JSON.parse(l.slice(5).trim()));
