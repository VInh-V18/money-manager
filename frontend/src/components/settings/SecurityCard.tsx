/**
 * The "Bao mat dang nhap" trong Cai dat:
 *  - Passkey (WebAuthn): dang nhap bang van tay / khuon mat / PIN thiet bi; them, xem, xoa
 *  - Xac thuc 2 buoc (TOTP): quet QR bang ung dung Authenticator -> nhap ma 6 so de bat; tat va tao ma du phong moi can mat khau
 *  - Ma du phong: chi hien 1 lan ngay sau khi bat 2FA / tao moi
 */

import { useEffect, useState } from "react";
import { Copy, Fingerprint, KeyRound, ShieldCheck, ShieldOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { authService } from "@/services/authService";
import { createPasskey, passkeyErrorMessage, passkeySupported } from "@/lib/passkey";
import { formatDateTime } from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import type { PasskeyInfo } from "@/types";
import { toastError } from "@/lib/notify";

/** Passkey + xac thuc 2 buoc (TOTP) + ma du phong */
export function SecurityCard() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [passkeys, setPasskeys] = useState<PasskeyInfo[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<PasskeyInfo | null>(null);
  // Trinh duyet co WebAuthn khong (khong co thi khoa nut them)
  const supported = passkeySupported();

  // 2FA
  // Dang bat 2FA: khoa bi mat + anh QR server vua tao (chua bat cho toi khi nhap dung ma)
  const [setup, setSetup] = useState<{ secret: string; qrCodeDataUrl: string } | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  // Dang hoi mat khau cho thao tac nao: tat 2FA / tao ma du phong moi
  const [mode, setMode] = useState<"disable" | "regenerate" | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    authService
      .passkeys()
      .then(setPasskeys)
      .catch(() => setPasskeys([]));
  }, []);

  // Tao passkey tren thiet bi (trinh duyet hien hop thoai van tay / PIN) roi luu len server
  const addPasskey = async () => {
    setAdding(true);
    try {
      const passkey = await createPasskey(defaultPasskeyName());
      setPasskeys((prev) => [passkey, ...(prev || [])]);
      toast.success("Đã thêm passkey. Lần sau bạn có thể đăng nhập không cần mật khẩu.");
    } catch (err) {
      toast.error(passkeyErrorMessage(err, "Không thêm được passkey"));
    } finally {
      setAdding(false);
    }
  };

  const removePasskey = async () => {
    if (!removing) return;
    try {
      await authService.deletePasskey(removing.id);
      setPasskeys((prev) => (prev || []).filter((p) => p.id !== removing.id));
      toast.success("Đã xoá passkey");
      setRemoving(null);
    } catch (err) {
      toastError(err);
    }
  };

  // Buoc 1 bat 2FA: lay khoa + QR
  const startSetup = async () => {
    setBusy(true);
    try {
      const data = await authService.setup2FA();
      setSetup({ secret: data.secret, qrCodeDataUrl: data.qrCodeDataUrl });
      setCode("");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  // Buoc 2: nhap ma 6 so tu ung dung -> server bat 2FA va tra ma du phong
  const enable = async () => {
    setBusy(true);
    try {
      const { backupCodes: codes } = await authService.enable2FA(code);
      setBackupCodes(codes);
      setSetup(null);
      if (user) setUser({ ...user, twoFactorEnabled: true });
      toast.success("Đã bật xác thực 2 bước");
    } catch (err) {
      toastError(err, "Mã chưa đúng, hãy thử mã mới trong ứng dụng");
    } finally {
      setBusy(false);
    }
  };

  // Tat 2FA hoac tao ma du phong moi (ma cu het hieu luc), deu can mat khau
  const confirmPassword = async () => {
    setBusy(true);
    try {
      if (mode === "disable") {
        await authService.disable2FA(password);
        if (user) setUser({ ...user, twoFactorEnabled: false });
        setBackupCodes(null);
        toast.success("Đã tắt xác thực 2 bước");
      } else {
        const { backupCodes: codes } = await authService.regenerateBackupCodes(password);
        setBackupCodes(codes);
        toast.success("Đã tạo mã dự phòng mới, mã cũ hết hiệu lực");
      }
      setMode(null);
      setPassword("");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  const copyCodes = () => {
    if (!backupCodes) return;
    void navigator.clipboard?.writeText(backupCodes.join("\n")).then(() => toast.success("Đã sao chép mã dự phòng"));
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-5" /> Bảo mật đăng nhập
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <section className="space-y-3" aria-label="Passkey">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <Fingerprint className="size-4" /> Passkey
              </p>
              <p className="text-xs text-muted-foreground">
                Đăng nhập bằng vân tay, khuôn mặt hoặc mã PIN của thiết bị. Không cần mật khẩu và không hỏi thêm mã 2 bước.
              </p>
            </div>
            <Button size="sm" onClick={addPasskey} loading={adding} disabled={!supported}>
              <KeyRound /> Thêm passkey
            </Button>
          </div>
          {!supported && <p className="text-xs text-muted-foreground">Trình duyệt này chưa hỗ trợ passkey.</p>}
          {passkeys && passkeys.length > 0 && (
            <ul className="divide-y rounded-lg border" aria-label="Danh sách passkey">
              {passkeys.map((p) => (
                <li key={p.id} className="flex items-center gap-3 p-3">
                  <Fingerprint className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{p.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {p.backedUp ? "Đồng bộ qua tài khoản thiết bị" : "Chỉ trên thiết bị này"} · Dùng lần cuối:{" "}
                      {p.lastUsedAt ? formatDateTime(p.lastUsedAt) : "chưa dùng"}
                    </p>
                  </div>
                  <Button variant="ghost" size="icon-sm" aria-label={`Xoá passkey ${p.name}`} onClick={() => setRemoving(p)}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-3 border-t pt-5" aria-label="Xác thực 2 bước">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Xác thực 2 bước (ứng dụng Authenticator)</p>
              <p className="text-xs text-muted-foreground">
                {user?.twoFactorEnabled
                  ? "Đang bật: đăng nhập bằng mật khẩu cần thêm mã 6 số."
                  : "Đăng nhập bằng mật khẩu sẽ cần thêm mã 6 số từ Google Authenticator, Microsoft Authenticator..."}
              </p>
            </div>
            {user?.twoFactorEnabled ? (
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="outline" onClick={() => setMode("regenerate")}>
                  Mã dự phòng mới
                </Button>
                <Button size="sm" variant="outline" onClick={() => setMode("disable")}>
                  <ShieldOff /> Tắt
                </Button>
              </div>
            ) : (
              !setup && (
                <Button size="sm" variant="outline" onClick={startSetup} loading={busy}>
                  Bật
                </Button>
              )
            )}
          </div>

          {setup && (
            <div className="grid gap-4 rounded-lg border p-3 sm:grid-cols-[160px_1fr]">
              <img src={setup.qrCodeDataUrl} alt="Mã QR để thêm vào ứng dụng Authenticator" className="size-40 rounded bg-white p-1" />
              <div className="space-y-3">
                <p className="text-sm">
                  Quét mã QR bằng ứng dụng Authenticator, hoặc nhập khoá:{" "}
                  <code className="break-all rounded bg-muted px-1 py-0.5 text-xs">{setup.secret}</code>
                </p>
                <div className="space-y-1.5">
                  <Label htmlFor="totp-code">Mã 6 số trong ứng dụng</Label>
                  <Input
                    id="totp-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    // Chi giu chu so
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  />
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={enable} loading={busy} disabled={code.length !== 6}>
                    Xác nhận và bật
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setSetup(null)}>
                    Huỷ
                  </Button>
                </div>
              </div>
            </div>
          )}

          {mode && (
            <div className="space-y-2 rounded-lg border p-3">
              <Label htmlFor="confirm-password">
                {mode === "disable" ? "Nhập mật khẩu để tắt xác thực 2 bước" : "Nhập mật khẩu để tạo mã dự phòng mới"}
              </Label>
              <Input id="confirm-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <div className="flex gap-2">
                <Button size="sm" variant={mode === "disable" ? "destructive" : "default"} onClick={confirmPassword} loading={busy} disabled={!password}>
                  Xác nhận
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setMode(null)}>
                  Huỷ
                </Button>
              </div>
            </div>
          )}

          {backupCodes && (
            <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/30">
              <p className="text-sm font-medium">Mã dự phòng (chỉ hiện một lần)</p>
              <p className="text-xs text-muted-foreground">Mỗi mã dùng được 1 lần khi bạn mất điện thoại. Hãy lưu ở nơi an toàn.</p>
              <ul className="grid grid-cols-2 gap-1 font-mono text-sm" aria-label="Mã dự phòng">
                {backupCodes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
              <Button size="sm" variant="outline" onClick={copyCodes}>
                <Copy /> Sao chép
              </Button>
            </div>
          )}
        </section>
      </CardContent>
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Xoá passkey "${removing?.name || ""}"?`}
        description="Thiết bị dùng passkey này sẽ không đăng nhập không mật khẩu được nữa. Nhớ xoá luôn passkey trong trình quản lý mật khẩu của thiết bị."
        confirmText="Xoá"
        onConfirm={removePasskey}
      />
    </Card>
  );
}

/**
 * Dung de nguoi dung phan biet cac passkey trong danh sach
 * Ten mac dinh: trinh duyet + he dieu hanh, vd "Chrome trên Windows"
 */
const defaultPasskeyName = () => {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Trình duyệt";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} trên ${os}` : browser;
};
