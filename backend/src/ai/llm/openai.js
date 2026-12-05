/**
 * Adapter cho moi API tuong thich OpenAI Chat Completions:
 * OpenAI, OpenRouter, Groq, Ollama (http://localhost:11434/v1), LM Studio, vLLM...
 */
import { readSseStream } from "./sse.js";
import { LlmError, RETRYABLE_STATUS, combineSignals, withModelFallback } from "./errors.js";

/** Doi lich su chat chung -> messages chuan OpenAI (system, user, assistant + tool_calls, tool) */
export const toOpenAiMessages = (system, messages) => {
  const out = [];
  if (system) out.push({ role: "system", content: system });
  for (const msg of messages) {
    if (msg.role === "user") {
      // anh (hoa don...) gui kem theo chuan image_url data URI (OpenAI, Ollama vision, OpenRouter)
      out.push({
        role: "user",
        content: msg.images?.length
          ? [
              { type: "text", text: String(msg.content ?? "") },
              ...msg.images.map((img) => ({ type: "image_url", image_url: { url: `data:${img.mimeType};base64,${img.data}` } })),
            ]
          : String(msg.content ?? ""),
      });
    }
    else if (msg.role === "assistant") {
      const entry = { role: "assistant", content: msg.content || null };
      if (msg.toolCalls?.length) {
        entry.tool_calls = msg.toolCalls.map((c) => ({
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: JSON.stringify(c.args || {}) },
        }));
      }
      out.push(entry);
    } else if (msg.role === "tool") {
      out.push({ role: "tool", tool_call_id: msg.toolCallId, content: JSON.stringify(msg.content) });
    }
  }
  return out;
};

/** Adapter cho moi API tuong thich OpenAI (/chat/completions), ho tro stream va goi tool */
export const createOpenAiProvider = ({ baseUrl, apiKey, model, timeoutMs = 60000, fetchImpl = fetch }) => {
  const url = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;

  const generate = async ({ system, messages, tools, toolChoice = "auto", temperature = 0.3, maxOutputTokens = 2048, onTextDelta, signal }) =>
    withModelFallback([model], 2, async (modelName, state) => {
      const body = {
        model: modelName,
        messages: toOpenAiMessages(system, messages),
        temperature,
        max_tokens: maxOutputTokens,
        stream: true,
        stream_options: { include_usage: true },
      };
      if (tools?.length) {
        body.tools = tools.map((t) => ({
          type: "function",
          function: { name: t.name, description: t.description, parameters: t.parameters },
        }));
        body.tool_choice = toolChoice === "none" ? "none" : "auto";
      }

      const res = await fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify(body),
        signal: combineSignals(signal, timeoutMs),
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        const msg = payload?.error?.message || `LLM lỗi HTTP ${res.status}`;
        throw new LlmError(msg, res.status === 429 ? 429 : 502, { retryable: RETRYABLE_STATUS.has(res.status) });
      }

      let text = "";
      const calls = new Map(); // index -> { id, name, args }
      let usage = null;

      await readSseStream(res, (data) => {
        if (data === "[DONE]") return;
        let chunk;
        try {
          chunk = JSON.parse(data);
        } catch {
          return;
        }
        if (chunk.usage) usage = chunk.usage;
        const delta = chunk.choices?.[0]?.delta;
        if (!delta) return;
        if (delta.content) {
          text += delta.content;
          state.started = true;
          onTextDelta?.(delta.content);
        }
        for (const tc of delta.tool_calls || []) {
          const idx = tc.index ?? 0;
          const cur = calls.get(idx) || { id: tc.id || `call_${idx}`, name: "", args: "" };
          if (tc.id) cur.id = tc.id;
          if (tc.function?.name) cur.name += tc.function.name;
          if (tc.function?.arguments) cur.args += tc.function.arguments;
          calls.set(idx, cur);
        }
      });

      const toolCalls = [...calls.values()].map((c) => {
        let args = {};
        try {
          args = c.args ? JSON.parse(c.args) : {};
        } catch {
          args = { __invalidJson: c.args };
        }
        return { id: c.id, name: c.name, args };
      });

      return {
        text,
        toolCalls,
        model: modelName,
        usage: usage ? { inputTokens: usage.prompt_tokens || 0, outputTokens: usage.completion_tokens || 0 } : null,
      };
    }, signal);

  return { name: "openai", model, generate };
};
