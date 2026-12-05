/** Thong bao loi dang toast (sonner) dung chung cho moi trang. */

import { toast } from "sonner";
import { getErrorMessage } from "@/lib/axios";

/**
 * Bao loi cho nguoi dung theo 1 cach thong nhat: thong bao tu backend (tieng Viet) neu co,
 * khong thi `fallback`. Muon them log / Sentry cho moi loi hien len UI thi sua o day.
 */
export const toastError = (err: unknown, fallback?: string) => toast.error(getErrorMessage(err, fallback));
