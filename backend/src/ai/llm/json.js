/** Goi LLM "mot phat" va lay JSON tu cau tra loi (phan loai, doc hoa don, tach cau nhap giao dich). */

import { getLlmProvider, isAiConfigured } from "./index.js";

/**
 * Goi LLM dang cau hinh (Gemini / OpenAI-compatible / Ollama) va lay JSON trong cau tra loi.
 * Dung cho tac vu "mot phat" (phan loai, doc hoa don, tach cau nhap giao dich) thay cho
 * goi thang API Gemini -> chay voi moi nha cung cap, test duoc bang LLM gia.
 * @param {string} prompt
 * @param {{ system?: string, images?: Array<{ mimeType: string, data: string }>, signal?: AbortSignal }} [options]
 * @returns {Promise<object|null>} null neu chua cau hinh AI hoac khong doc duoc JSON
 */
export const generateJson = async (prompt, { system, images, signal } = {}) => {
  if (!isAiConfigured()) return null;
  const out = await getLlmProvider().generate({
    system: system || "Bạn là trợ lý tài chính. Chỉ trả về JSON hợp lệ, không giải thích.",
    messages: [{ role: "user", content: prompt, ...(images?.length ? { images } : {}) }],
    tools: [],
    signal,
  });
  const match = String(out?.text || "").match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
};
