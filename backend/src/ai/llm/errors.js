import { AppError } from "../../utils/errors.js";

export const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

export class LlmError extends AppError {
  constructor(message, statusCode = 502, { retryable = false } = {}) {
    super(message, statusCode);
    this.retryable = retryable;
  }
}

export const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(signal.reason || new Error("aborted"));
    }, { once: true });
  });

export const combineSignals = (signal, timeoutMs) => {
  const signals = [AbortSignal.timeout(timeoutMs)];
  if (signal) signals.push(signal);
  return AbortSignal.any(signals);
};

/**
 * Thu lan luot cac model, moi model toi da `attempts` lan voi loi tam thoi.
 * Chi retry khi CHUA phat text ra client (started=false), tranh lap noi dung.
 */
export const withModelFallback = async (models, attempts, run, signal) => {
  let lastError;
  for (const model of models) {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const state = { started: false };
      try {
        return await run(model, state);
      } catch (err) {
        if (signal?.aborted) throw err;
        lastError = err;
        const retryable = err.retryable || err.name === "TimeoutError" || err.cause?.code === "ECONNRESET";
        if (state.started || !retryable) throw err;
        await sleep(600 * (attempt + 1), signal);
      }
    }
  }
  throw lastError;
};
