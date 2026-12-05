/**
 * Bieu tuong tren header khi mat mang hoac con giao dich chua gui duoc (nhap luc offline).
 * Bam vao: xem danh sach, xoa giao dich loi, bam "Dong bo ngay".
 */

import { useCallback, useEffect, useState } from "react";
import { CloudOff, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { offlineQueue, type QueuedOperation } from "@/lib/offlineQueue";
import { syncOfflineQueue } from "@/lib/offlineSync";
import { useAuthStore } from "@/stores/useAuthStore";
import { cn, formatCurrency, formatDateTime } from "@/lib/utils";

/** Trang thai co mang cua trinh duyet (theo su kien online / offline) */
const useOnline = () => {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
};

/** Bieu tuong tren header: mat mang / con giao dich cho dong bo */
export function OfflineIndicator() {
  const online = useOnline();
  const offlineSession = useAuthStore((s) => s.offline);
  const userId = useAuthStore((s) => s.user?.id);
  const [items, setItems] = useState<QueuedOperation[]>([]);
  const [open, setOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(async () => {
    const all = await offlineQueue.list();
    // Chi hien giao dich cua tai khoan dang dang nhap (may dung chung nhieu tai khoan)
    setItems(all.filter((op) => !op.userId || op.userId === userId));
  }, [userId]);

  useEffect(() => {
    void load();
    // Hang doi thay doi (them / gui xong / loi) -> tai lai; tra ve ham huy dang ky khi go component
    return offlineQueue.onChange(() => void load());
  }, [load]);

  // Co mang, phien binh thuong, khong co gi cho -> khong hien gi
  if (online && !offlineSession && items.length === 0) return null;

  // Gui ngay cac giao dich dang cho (thay vi doi lan dong bo tu dong)
  const syncNow = async () => {
    setSyncing(true);
    try {
      const result = await syncOfflineQueue();
      if (result.sent) toast.success(`Đã đồng bộ ${result.sent} giao dịch`);
      else if (!navigator.onLine) toast.info("Vẫn chưa có mạng");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "relative flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium",
          online ? "bg-amber-500/15 text-amber-700" : "bg-red-500/15 text-red-600"
        )}
        title={online ? "Có giao dịch chờ đồng bộ" : "Đang mất mạng"}
      >
        <CloudOff className="size-4" />
        <span className="hidden sm:inline">{online ? "Chờ đồng bộ" : "Ngoại tuyến"}</span>
        {items.length > 0 && <span className="rounded-full bg-current/20 px-1.5">{items.length}</span>}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Giao dịch chờ đồng bộ</DialogTitle>
            <DialogDescription>
              {online
                ? "Các giao dịch nhập lúc mất mạng sẽ được gửi lên tự động."
                : "Bạn đang ngoại tuyến. Giao dịch mới được lưu trên máy và gửi khi có mạng."}
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-72 space-y-2 overflow-y-auto">
            {items.length === 0 && <li className="text-sm text-muted-foreground">Không có giao dịch nào đang chờ.</li>}
            {items.map((op) => (
              <li key={op.id} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-medium">{op.label}</div>
                  <div className="text-xs text-muted-foreground">
                    {formatDateTime(op.createdAt)}
                    {op.status === "failed" && <span className="text-red-600"> · {op.lastError}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {op.amount !== undefined && <span className="font-semibold">{formatCurrency(op.amount, op.currency)}</span>}
                  {op.status === "failed" && (
                    <Button size="icon-sm" variant="ghost" onClick={() => offlineQueue.remove(op.id)} title="Xóa" aria-label="Xóa giao dịch lỗi">
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <Button onClick={syncNow} loading={syncing} disabled={!online}>
            <RefreshCw className="size-4" /> Đồng bộ ngay
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
