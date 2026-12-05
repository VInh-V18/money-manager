/**
 * Adapter Gemini (REST v1beta) - streaming + function calling.
 *
 * Dinh dang message chuan hoa dung trong agent:
 *   { role: "user", content }
 *   { role: "assistant", content, toolCalls: [{ id, name, args }], raw }
 *   { role: "tool", toolCallId, name, content }
 * `raw` giu nguyen parts cua Gemini de gui lai (bat buoc voi thoughtSignature cua 2.5).
 */
import { readSseStream } from "./sse.js";
import { LlmError, RETRYABLE_STATUS, combineSignals, withModelFallback } from "./errors.js";

const BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";

/** Doi lich su chat chung cua app -> dinh dang "contents" cua Gemini (user / model / functionCall / functionResponse) */
export const toGeminiContents = (messages) => {
  const contents = [];
  for (const msg of messages) {
    if (msg.role === "user") {
      contents.push({
        role: "user",
        parts: [
          { text: String(msg.content ?? "") },
          ...(msg.images || []).map((img) => ({ inlineData: { mimeType: img.mimeType, data: img.data } })),
        ],
      });
    } else if (msg.role === "assistant") {
      const parts = msg.raw?.length
        ? msg.raw
        : [
            ...(msg.content ? [{ text: msg.content }] : []),
            ...(msg.toolCalls || []).map((c) => ({ functionCall: { name: c.name, args: c.args || {} } })),
          ];
      if (parts.length) contents.push({ role: "model", parts });
    } else if (msg.role === "tool") {
      const part = { functionResponse: { name: msg.name, response: { result: msg.content } } };
      const last = contents[contents.length - 1];
      // Gom cac ket qua tool lien tiep vao 1 turn (Gemini yeu cau)
      if (last?.role === "user" && last.parts.every((p) => p.functionResponse)) last.parts.push(part);
      else contents.push({ role: "user", parts: [part] });
    }
  }
  return contents;
};

/** Danh sach tool -> functionDeclarations cua Gemini */
export const toGeminiTools = (tools) =>
  tools?.length
    ? [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })) }]
    : undefined;

/** Adapter Gemini: generate() goi API (stream neu co onTextDelta), model chinh qua tai thi thu lan luot model du phong */
export const createGeminiProvider = ({ apiKey, model, fallbackModels = [], timeoutMs = 60000, fetchImpl = fetch }) => {
  const models = [...new Set([model, ...fallbackModels].filter(Boolean))];

  const generate = async ({ system, messages, tools, toolChoice = "auto", temperature = 0.3, maxOutputTokens = 2048, onTextDelta, signal }) =>
    withModelFallback(models, 2, async (modelName, state) => {
      const body = {
        systemInstruction: system ? { parts: [{ text: system }] } : undefined,
        contents: toGeminiContents(messages),
        tools: toGeminiTools(tools),
        toolConfig: tools?.length
          ? { functionCallingConfig: { mode: toolChoice === "none" ? "NONE" : "AUTO" } }
          : undefined,
        generationConfig: { temperature, maxOutputTokens },
      };

      const res = await fetchImpl(`${BASE_URL}/${modelName}:streamGenerateContent?alt=sse`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(body),
        signal: combineSignals(signal, timeoutMs),
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        const msg = payload?.error?.message || `Gemini lỗi HTTP ${res.status}`;
        throw new LlmError(msg, res.status === 429 ? 429 : 502, { retryable: RETRYABLE_STATUS.has(res.status) });
      }

      let text = "";
      const rawParts = [];
      const toolCalls = [];
      let usage = null;
      let finishReason = null;
      let blocked = null;

      await readSseStream(res, (data) => {
        let chunk;
        try {
          chunk = JSON.parse(data);
        } catch {
          return;
        }
        if (chunk.promptFeedback?.blockReason) blocked = chunk.promptFeedback.blockReason;
        const cand = chunk.candidates?.[0];
        if (cand?.finishReason) finishReason = cand.finishReason;
        for (const part of cand?.content?.parts || []) {
          if (part.functionCall) {
            rawParts.push(part);
            toolCalls.push({
              id: `call_${toolCalls.length}_${Date.now().toString(36)}`,
              name: part.functionCall.name,
              args: part.functionCall.args || {},
            });
          } else if (typeof part.text === "string") {
            if (part.thought) continue; // bo qua "suy nghi" noi bo
            rawParts.push(part);
            text += part.text;
            if (part.text) {
              state.started = true;
              onTextDelta?.(part.text);
            }
          }
        }
        if (chunk.usageMetadata) usage = chunk.usageMetadata;
      });

      if (blocked) throw new LlmError(`Gemini chặn nội dung (${blocked})`, 422);
      if (!text && !toolCalls.length && finishReason && !["STOP", "MAX_TOKENS"].includes(finishReason)) {
        throw new LlmError(`Gemini không trả lời (finishReason=${finishReason})`, 502);
      }

      // gop cac text part lien tiep cho gon lich su
      const raw = [];
      for (const p of rawParts) {
        const last = raw[raw.length - 1];
        if (p.text !== undefined && last?.text !== undefined && !p.thoughtSignature && !last.thoughtSignature) last.text += p.text;
        else raw.push({ ...p });
      }

      return {
        text,
        toolCalls,
        raw,
        model: modelName,
        usage: usage
          ? { inputTokens: usage.promptTokenCount || 0, outputTokens: usage.candidatesTokenCount || 0 }
          : null,
      };
    }, signal);

  return { name: "gemini", model: models[0], generate };
};
