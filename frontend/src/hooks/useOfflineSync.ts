/** Hook dong bo giao dich nhap luc mat mang (goi 1 lan trong AppLayout). */

import { useEffect } from "react";
import { toast } from "sonner";
import { offlineQueue } from "@/lib/offlineQueue";
import { syncOfflineQueue } from "@/lib/offlineSync";
import { useAuthStore } from "@/stores/useAuthStore";

/**
 * Dong bo hang doi offline: khi mo app, khi co mang tro lai va moi phut neu con viec.
 * Dat 1 lan trong layout chinh.
 */
export function useOfflineSync() {
  const resumeSession = useAuthStore((s) => s.resumeSession);
  useEffect(() => {
    const run = async () => {
      await resumeSession();
      const result = await syncOfflineQueue();
      if (result.sent) toast.success(`Đã đồng bộ ${result.sent} giao dịch nhập lúc mất mạng`);
      if (result.failed) toast.error(`${result.failed} giao dịch offline không gửi được — xem biểu tượng đám mây`);
    };
    void run();
    window.addEventListener("online", run);
    const timer = window.setInterval(async () => {
      if ((await offlineQueue.list()).some((op) => op.status === "pending")) void run();
    }, 60_000);
    return () => {
      window.removeEventListener("online", run);
      window.clearInterval(timer);
    };
  }, [resumeSession]);
}

