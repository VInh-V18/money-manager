/**
 * Hop thoai chia se vi (chu vi dung, mo tu trang Vi): moi thanh vien qua email (nguoi nhan phai chap nhan),
 * doi quyen (duoc ghi chep / chi xem), xoa thanh vien. Giao dich thanh vien ghi van tinh vao so cua chu vi.
 */

import { useCallback, useEffect, useState } from "react";
import { UserPlus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { walletService, type WalletMemberInfo } from "@/services/walletService";
import type { Wallet } from "@/types";
import { toastError } from "@/lib/notify";

/** Nhan quyen thanh vien */
const ROLE_LABEL = { editor: "Được ghi chép", viewer: "Chỉ xem" } as const;

/** Chu vi quan ly thanh vien: moi qua email, doi quyen, xoa */
export function WalletMembersDialog({ wallet, onClose }: { wallet: Wallet | null; onClose: () => void }) {
  const [members, setMembers] = useState<WalletMemberInfo[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!wallet) return;
    try {
      setMembers((await walletService.members(wallet.id)).members);
    } catch (err) {
      toastError(err);
    }
  }, [wallet]);

  // Mo hop thoai (hoac doi vi): xoa o email, tai danh sach thanh vien
  useEffect(() => {
    if (wallet) {
      setEmail("");
      void load();
    }
  }, [wallet, load]);

  // Gui loi moi; thanh vien o trang thai cho toi khi nguoi nhan chap nhan
  const invite = async () => {
    if (!wallet || !email.trim()) return;
    setBusy(true);
    try {
      await walletService.inviteMember(wallet.id, email.trim(), role);
      toast.success("Đã gửi lời mời, chờ người nhận chấp nhận");
      setEmail("");
      await load();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  // Doi quyen ngay khi chon (khong co nut Luu)
  const changeRole = async (m: WalletMemberInfo, next: "editor" | "viewer") => {
    if (!wallet) return;
    try {
      await walletService.updateMemberRole(wallet.id, m.id, next);
      await load();
    } catch (err) {
      toastError(err);
    }
  };

  const remove = async (m: WalletMemberInfo) => {
    if (!wallet) return;
    try {
      await walletService.removeMember(wallet.id, m.id);
      await load();
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <Dialog open={!!wallet} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="size-5" /> Chia sẻ ví "{wallet?.name}"
          </DialogTitle>
          <DialogDescription>
            Thành viên ghi chép được thêm/sửa giao dịch trong ví này; số liệu vẫn tính vào sổ của bạn.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            type="email"
            placeholder="Email người được mời"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && invite()}
          />
          <Select value={role} onValueChange={(v) => setRole(v as "editor" | "viewer")}>
            <SelectTrigger className="sm:w-40" aria-label="Quyền">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="editor">{ROLE_LABEL.editor}</SelectItem>
              <SelectItem value="viewer">{ROLE_LABEL.viewer}</SelectItem>
            </SelectContent>
          </Select>
          <Button onClick={invite} loading={busy} disabled={!email.trim()}>
            <UserPlus className="size-4" /> Mời
          </Button>
        </div>

        <ul className="space-y-2">
          {members.length === 0 && <li className="text-sm text-muted-foreground">Chưa chia sẻ với ai.</li>}
          {members.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-2 rounded-lg border p-2">
              <div className="min-w-0">
                <div className="truncate font-medium">{m.user?.displayName || "Người dùng"}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {m.user?.email}
                  {m.status === "pending" && " · đang chờ chấp nhận"}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Select value={m.role} onValueChange={(v) => changeRole(m, v as "editor" | "viewer")}>
                  <SelectTrigger className="h-8 w-36 text-xs" aria-label={`Quyền của ${m.user?.displayName}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="editor">{ROLE_LABEL.editor}</SelectItem>
                    <SelectItem value="viewer">{ROLE_LABEL.viewer}</SelectItem>
                  </SelectContent>
                </Select>
                <Button size="icon-sm" variant="ghost" onClick={() => remove(m)} title="Xóa khỏi ví" aria-label={`Xóa ${m.user?.displayName}`}>
                  <X className="size-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
