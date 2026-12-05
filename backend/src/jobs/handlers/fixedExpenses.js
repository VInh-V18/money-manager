/** Job: sinh giao dich chi co dinh den han */
import { generateDueFixedExpenses } from "../../services/fixedExpenseService.js";

/**
 * Job 1: Quét chi cố định đến hạn — 00:05 mỗi ngày
 */
export const fixedExpenseJob = async () => {
  const result = await generateDueFixedExpenses();
  return {
    generated: result.generated,
    warned: result.warned,
    scanned: result.scanned,
    failures: Number(result.failed) || 0,
  };
};
