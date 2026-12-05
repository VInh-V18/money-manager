import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { accountService } from "@/services/accountService";
import { useAuthStore } from "@/stores/useAuthStore";
import { getErrorMessage } from "@/lib/axios";
import { formatDateTime } from "@/lib/utils";

/** Nhac o moi trang khi tai khoan dang cho xoa (nguoi khac chiem phien cung bi lo ngay) */
export function DeletionBanner() {
  const scheduledAt = useAuthStore((s) => s.user?.deletionScheduledAt ?? null);
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const [busy, setBusy] = useState(false);
  if (!scheduledAt) return null;

  const cancel = async () => {
    setBusy(true);
    try {
      await accountService.cancelDeletion();
      await fetchMe();
      toast.success("Đã huỷ xoá tài khoản");
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
      <span>
        Tài khoản sẽ bị <b>xoá vĩnh viễn</b> lúc {formatDateTime(scheduledAt)}. <Link to="/settings" className="underline">Tải dữ liệu</Link> trước khi xoá.
      </span>
      <Button size="sm" variant="outline" onClick={cancel} loading={busy}>
        Huỷ xoá
      </Button>
    </div>
  );
}
