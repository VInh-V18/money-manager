/**
 * Muc "Thong bao day" trong the Cai dat thong bao. Co 2 cong tac doc lap:
 *  - cua tai khoan (luu tren server): tat -> khong gui push toi thiet bi nao
 *  - cua thiet bi dang dung: dang ky / huy dang ky nhan push (Web Push tren trinh duyet, FCM tren app)
 */

import { useEffect, useState } from "react";
import { BellRing, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { disablePush, enablePush, getPushState, pushSupported, type PushState } from "@/lib/push";
import { pushService } from "@/services/pushService";
import { toastError } from "@/lib/notify";

interface Props {
  /** tuy chon cua tai khoan: tat -> khong gui push toi thiet bi nao */
  accountEnabled: boolean;
  disabled?: boolean;
  onAccountChange: (enabled: boolean) => void;
}

/** Mo ta trang thai push cua thiet bi nay */
const STATE_TEXT: Record<PushState, string> = {
  unsupported: "Trình duyệt này chưa hỗ trợ thông báo đẩy.",
  denied: "Bạn đã chặn thông báo cho trang này — mở lại trong cài đặt trang của trình duyệt.",
  off: "Thiết bị này chưa nhận thông báo đẩy.",
  on: "Thiết bị này đang nhận thông báo đẩy.",
};

/** Thong bao day: bat cho thiet bi dang dung + cong tac chung cua tai khoan */
export function PushSettings({ accountEnabled, disabled, onAccountChange }: Props) {
  const [state, setState] = useState<PushState>("off");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pushSupported()) {
      setState("unsupported");
      return;
    }
    // Trang thai thuc te: trinh duyet da cho phep chua, da dang ky chua
    void getPushState().then(setState).catch(() => setState("off"));
  }, []);

  // Bat / tat tren thiet bi nay; bat thiet bi ma cong tac tai khoan dang tat -> bat luon cong tac tai khoan
  const toggleDevice = async () => {
    setBusy(true);
    try {
      if (state === "on") {
        await disablePush();
        setState("off");
        toast.success("Đã tắt thông báo đẩy trên thiết bị này");
      } else {
        await enablePush();
        setState("on");
        if (!accountEnabled) onAccountChange(true);
        toast.success("Đã bật thông báo đẩy trên thiết bị này");
      }
    } catch (err) {
      toastError(err, "Không bật được thông báo đẩy");
      // Loi (vd nguoi dung chan quyen) -> doc lai trang thai thuc te
      setState(await getPushState().catch(() => "off" as PushState));
    } finally {
      setBusy(false);
    }
  };

  // Gui 1 thong bao thu toi cac thiet bi da dang ky
  const sendTest = async () => {
    setBusy(true);
    try {
      const result = await pushService.test();
      if (result.sent) toast.success(result.message);
      else toast.info(result.message);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <span>
          <span className="flex items-center gap-1.5 text-sm font-medium">
            <BellRing className="size-4" /> Thông báo đẩy
          </span>
          <span className="text-xs text-muted-foreground">
            Nhận cảnh báo ngân sách, hóa đơn đến hạn, dòng tiền... ngay cả khi không mở ứng dụng. {STATE_TEXT[state]}
          </span>
        </span>
        <label className="flex shrink-0 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={accountEnabled}
            disabled={disabled}
            onChange={(e) => onAccountChange(e.target.checked)}
          />
          Gửi tới các thiết bị của tôi
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={state === "on" ? "outline" : "default"} onClick={toggleDevice} loading={busy} disabled={state === "unsupported" || state === "denied"}>
          {state === "on" ? "Tắt trên thiết bị này" : "Bật trên thiết bị này"}
        </Button>
        <Button size="sm" variant="outline" onClick={sendTest} disabled={busy || state !== "on"}>
          <Send /> Gửi thử
        </Button>
      </div>
    </div>
  );
}
