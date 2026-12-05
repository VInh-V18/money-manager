import { useState } from "react";
import { Download, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { accountService } from "@/services/accountService";
import { downloadBlob } from "@/services/reportService";
import { useAuthStore } from "@/stores/useAuthStore";
import { getErrorMessage } from "@/lib/axios";
import { formatDateTime } from "@/lib/utils";

/** Quyen rieng tu: tai toan bo du lieu + xoa tai khoan (hen 7 ngay, huy duoc) */
export function PrivacyCard() {
  const user = useAuthStore((s) => s.user);
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const [exporting, setExporting] = useState(false);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const scheduledAt = user?.deletionScheduledAt ?? null;

  const exportAll = async () => {
    setExporting(true);
    try {
      const { blob, filename } = await accountService.exportAll();
      downloadBlob(blob, filename);
      toast.success("Đã tải toàn bộ dữ liệu");
    } catch (err) {
      toast.error(getErrorMessage(err, "Không tải được dữ liệu"));
    } finally {
      setExporting(false);
    }
  };

  const schedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await accountService.scheduleDeletion({ confirm, ...(password ? { password } : {}) });
      await fetchMe();
      setOpen(false);
      setPassword("");
      setConfirm("");
      toast.success("Đã hẹn xoá tài khoản sau 7 ngày");
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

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
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldAlert className="size-5" />
          Quyền riêng tư
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Tải mọi dữ liệu của bạn trong một tệp ZIP: bản sao lưu khôi phục được, giao dịch (CSV), ảnh hoá đơn, quy tắc, kết nối ngân hàng, lịch sử chat AI…
          </p>
          <Button variant="outline" onClick={exportAll} loading={exporting}>
            <Download className="size-4" /> Tải toàn bộ dữ liệu
          </Button>
        </div>
        <div className="space-y-2 border-t pt-4">
          {scheduledAt ? (
            <>
              <p className="text-sm text-destructive" role="status">
                Tài khoản sẽ bị xoá vĩnh viễn lúc <b>{formatDateTime(scheduledAt)}</b>.
              </p>
              <Button onClick={cancel} loading={busy}>
                Huỷ xoá tài khoản
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">Xoá tài khoản và toàn bộ dữ liệu. Có 7 ngày để đổi ý trước khi xoá vĩnh viễn.</p>
              <Button variant="destructive" onClick={() => setOpen(true)}>
                <Trash2 className="size-4" /> Xoá tài khoản
              </Button>
            </>
          )}
        </div>
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Xoá tài khoản?</DialogTitle>
            <DialogDescription>
              Sau 7 ngày, mọi ví, giao dịch, ảnh hoá đơn, kết nối ngân hàng và Telegram bị xoá vĩnh viễn, không khôi phục được. Nên tải dữ liệu trước.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={schedule} className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="del-password">Mật khẩu</Label>
              <Input id="del-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <p className="text-xs text-muted-foreground">Đăng nhập bằng Google/Facebook/GitHub? Đăng xuất, đăng nhập lại rồi để trống ô này (trong 10 phút).</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="del-confirm">Gõ XOA để xác nhận</Label>
              <Input id="del-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Giữ tài khoản
              </Button>
              <Button type="submit" variant="destructive" loading={busy} disabled={confirm.trim().toUpperCase() !== "XOA"}>
                Hẹn xoá sau 7 ngày
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
