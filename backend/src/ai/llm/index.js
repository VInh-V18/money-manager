/**
 * Chon nha cung cap LLM theo AI_PROVIDER (gemini mac dinh, hoac openai = moi API tuong thich OpenAI: OpenAI,
 * OpenRouter, Ollama, LM Studio...). Test thay bang LLM gia qua setLlmProviderForTesting.
 */

import env from "../../config/env.js";
import { createGeminiProvider } from "./gemini.js";
import { createOpenAiProvider } from "./openai.js";

let override = null;

/** Chi dung trong test: thay LLM that bang LLM gia lap */
export const setLlmProviderForTesting = (provider) => {
  override = provider;
};

/** Da du cau hinh de goi AI chua (thieu thi cac tinh nang AI tra 503 / tu lui ve cach khong dung AI) */
export const isAiConfigured = () => {
  if (override) return true;
  if (env.AI_PROVIDER === "openai") return Boolean(env.OPENAI_BASE_URL && env.OPENAI_MODEL);
  return Boolean(env.GEMINI_API_KEY);
};

/** Adapter LLM dang dung (tao moi moi lan goi, doc cau hinh tu env) */
export const getLlmProvider = () => {
  if (override) return override;
  if (env.AI_PROVIDER === "openai") {
    return createOpenAiProvider({
      baseUrl: env.OPENAI_BASE_URL,
      apiKey: env.OPENAI_API_KEY,
      model: env.OPENAI_MODEL,
      timeoutMs: env.AI_REQUEST_TIMEOUT_MS,
    });
  }
  return createGeminiProvider({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
    fallbackModels: env.GEMINI_FALLBACK_MODELS,
    timeoutMs: env.AI_REQUEST_TIMEOUT_MS,
  });
};
