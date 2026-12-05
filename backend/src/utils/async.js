// @ts-check
/** Tien ich bat dong bo nho: cho (sleep) va dat gioi han thoi gian cho 1 promise (withTimeout). */

/** Cho ms mili giay @param {number} ms @returns {Promise<void>} */
export const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Tu choi neu promise khong xong trong ms (khong huy tac vu goc).
 * @template T @param {Promise<T>} promise @param {number} ms @param {string} label
 * @returns {Promise<T>}
 */
export const withTimeout = (promise, ms, label) => {
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timeout ${ms}ms`)), ms);
  });
  return /** @type {Promise<T>} */ (Promise.race([promise, timeout]).finally(() => clearTimeout(timer)));
};
