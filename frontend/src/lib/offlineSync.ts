/** Dong bo hang doi offline len server khi co mang (goi tu useOfflineSync). */

import api from "@/lib/axios";
import { notifyTransactionsChanged, notifyWalletsChanged } from "@/lib/realtime";
import { offlineQueue, isNetworkError, type QueuedOperation } from "@/lib/offlineQueue";
import { useAuthStore } from "@/stores/useAuthStore";

let running: Promise<SyncResult> | null = null;  // dang dong bo -> lan goi khac dung chung, khong gui trung

/** Ket qua 1 lan dong bo: so giao dich da gui / gui loi (loi du lieu, khong thu lai) / con trong hang doi */
export interface SyncResult {
  sent: number;
  failed: number;
  remaining: number;
}

/** Gui lai 1 thao tac dung nhu luc tao, kem Idempotency-Key = id thao tac */
const send = (op: QueuedOperation) =>
  api.request({ method: op.method, url: op.url, data: op.body, headers: { "Idempotency-Key": op.id } });

/**
 * Gui lan luot cac thao tac dang cho. Dung lai khi gap loi mang (thu lai sau);
 * loi du lieu (4xx) -> danh dau "failed" de nguoi dung xem / xoa, khong chan hang doi.
 */
export const syncOfflineQueue = (): Promise<SyncResult> => {
  if (running) return running;
  running = (async () => {
    let sent = 0;
    let failed = 0;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return { sent, failed, remaining: (await offlineQueue.list()).length };
    }
    const currentUserId = useAuthStore.getState().user?.id;
    if (!currentUserId || !useAuthStore.getState().accessToken) {
      return { sent, failed, remaining: (await offlineQueue.list()).length };
    }
    for (const op of await offlineQueue.list()) {
      if (op.status === "failed") continue;
      if (op.userId && op.userId !== currentUserId) continue; // cua tai khoan khac tren may nay
      try {
        await send(op);
        await offlineQueue.remove(op.id);
        sent += 1;
      } catch (err) {
        if (isNetworkError(err)) break;
        const e = err as { response?: { status?: number; data?: { message?: string } } };
        const status = e.response?.status ?? 0;
        if (status === 401 || status === 429 || status >= 500) break; // het phien / qua tai -> thu lai sau
        await offlineQueue.update({
          ...op,
          attempts: op.attempts + 1,
          status: "failed",
          lastError: e.response?.data?.message || "Không gửi được",
        });
        failed += 1;
      }
    }
    if (sent) {
      notifyTransactionsChanged({ action: "create" });
      notifyWalletsChanged({ action: "update" });
    }
    return { sent, failed, remaining: (await offlineQueue.list()).length };
  })().finally(() => {
    running = null;
  });
  return running;
};
