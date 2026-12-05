/**
 * Chay thao tac DB trong transaction an toan: tu chay lai khi MySQL bao deadlock / cho khoa qua lau,
 * va hen viec ngoai DB (socket, email) chay SAU khi commit.
 */

import sequelize from "../config/database.js";
import { logger } from "./logger.js";
import { sleep } from "./async.js";

// MySQL/MariaDB error codes co the retry an toan vi toan bo transaction da rollback
const RETRYABLE_ERRNOS = new Set([
  1213, // ER_LOCK_DEADLOCK
  1205, // ER_LOCK_WAIT_TIMEOUT
]);

/** Loi co the chay lai khong (Sequelize boc loi MySQL o parent/original) */
export const isRetryableDbError = (err) => {
  const errno = err?.parent?.errno ?? err?.original?.errno ?? err?.errno;
  return RETRYABLE_ERRNOS.has(errno);
};


/**
 * Chay `work(dbTx)` trong 1 managed transaction. Neu DB bao deadlock / lock wait
 * timeout -> transaction da bi rollback toan bo, nen chay lai tu dau la an toan.
 *
 * Luu y: `work` KHONG duoc co side effect ngoai DB truoc khi commit
 * (socket/email). Hay dung dbTx.afterCommit(...) cho cac viec do.
 */
export const withTransaction = async (work, { retries = 3, baseDelayMs = 25 } = {}) => {
  let attempt = 0;
  for (;;) {
    try {
      return await sequelize.transaction((dbTx) => work(dbTx));
    } catch (err) {
      if (attempt >= retries || !isRetryableDbError(err)) throw err;
      attempt += 1;
      // Cho tang dan (25ms, 50ms, 100ms...) + ngau nhien de 2 transaction khong dung nhau lan nua
      const delay = baseDelayMs * 2 ** (attempt - 1) + Math.floor(Math.random() * baseDelayMs);
      logger.warn(`[DB] retry transaction lan ${attempt} sau loi lock: ${err.message}`);
      await sleep(delay);
    }
  }
};

/** Dang ky callback chay sau commit; neu khong co transaction thi chay ngay */
export const runAfterCommit = (dbTx, fn) => {
  // Chay fn, nuot loi (chi ghi log): loi gui thong bao khong duoc lam hong request da commit
  const safe = () => {
    Promise.resolve()
      .then(fn)
      .catch((err) => logger.warn(`[afterCommit] ${err.message}`));
  };
  if (dbTx && typeof dbTx.afterCommit === "function") dbTx.afterCommit(safe);
  else safe();
};
