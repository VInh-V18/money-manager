import env from "../../config/env.js";
import { createGeminiProvider } from "./gemini.js";
import { createOpenAiProvider } from "./openai.js";

let override = null;

/** Chi dung trong test: thay LLM that bang LLM gia lap */
export const setLlmProviderForTesting = (provider) => {
  override = provider;
};

export const isAiConfigured = () => {
  if (override) return true;
  if (env.AI_PROVIDER === "openai") return Boolean(env.OPENAI_BASE_URL && env.OPENAI_MODEL);
  return Boolean(env.GEMINI_API_KEY);
};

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
