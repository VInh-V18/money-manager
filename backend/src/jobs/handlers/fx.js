/** Job ty gia: lay ty gia moi, quy doi bu giao dich ngoai te */
import { backfillBaseAmounts, fetchLatestRates } from "../../services/currencyService.js";

/**
 * Job 9: Ty gia - 06:10 moi ngay: lay ty gia moi + quy doi bu giao dich vi ngoai te
 */
export const fxRatesJob = async () => {
  const { saved } = await fetchLatestRates();
  const converted = await backfillBaseAmounts();
  return { saved, converted };
};
