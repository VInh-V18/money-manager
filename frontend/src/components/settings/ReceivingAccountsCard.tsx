/**
 * The "Tai khoan nhan tien (VietQR)" trong Cai dat: luu so tai khoan ngan hang de tao ma QR chuyen khoan
 * (nhan tien, thu no, chia tien nhom). Chi can so tai khoan, khong lien ket ngan hang.
 */

import { useCallback, useEffect, useState } from "react";
import { QrCode, Plus, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { CurrencyInput } from "@/components/common/CurrencyInput";
import { QrDialog } from "@/components/vietqr/QrDialog";
import { vietQrService, type ReceivingAccount, type VietQr, type VietQrBank } from "@/services/vietQrService";
import { toastError } from "@/lib/notify";

/** Tai khoan nhan tien: dung de tao ma VietQR (nhan tien, thu no, chia tien nhom) */
export function ReceivingAccountsCard() {
  const [accounts, setAccounts] = useState<ReceivingAccount[]>([]);
  const [banks, setBanks] = useState<VietQrBank[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [bankBin, setBankBin] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<ReceivingAccount | null>(null);
  const [busy, setBusy] = useState(false);
  // Tai khoan dang mo hop "Tao ma" (null = dong); qr = ma vua tao, hien trong QrDialog
  const [qrFor, setQrFor] = useState<ReceivingAccount | null>(null);
  const [qrAmount, setQrAmount] = useState<number | null>(null);
  const [qrMessage, setQrMessage] = useState("");
  const [qr, setQr] = useState<VietQr | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, bankList] = await Promise.all([vietQrService.accounts(), vietQrService.banks()]);
      setAccounts(list);
      setBanks(bankList);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankBin) return toast.error("Chọn ngân hàng");
    setSaving(true);
    try {
      await vietQrService.addAccount({ bankBin, accountNumber, accountName: accountName.trim() || null });
      toast.success("Đã thêm tài khoản nhận tiền");
      setAdding(false);
      setAccountNumber("");
      setAccountName("");
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  // Dat lam tai khoan mac dinh (dung khi tao QR thu no / chia tien)
  const makeDefault = async (a: ReceivingAccount) => {
    try {
      await vietQrService.updateAccount(a.id, { isDefault: true });
      load();
    } catch (err) {
      toastError(err);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await vietQrService.removeAccount(deleting.id);
      setDeleting(null);
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  // Tao ma QR: khong nhap so tien thi nguoi chuyen tu nhap
  const makeQr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qrFor) return;
    setBusy(true);
    try {
      setQr(await vietQrService.receiveQr({ accountId: qrFor.id, ...(qrAmount ? { amount: qrAmount } : {}), ...(qrMessage.trim() ? { message: qrMessage.trim() } : {}) }));
      setQrFor(null);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <QrCode className="size-5" />
          Tài khoản nhận tiền (VietQR)
        </CardTitle>
        <p className="text-sm text-muted-foreground">Tạo mã QR chuyển khoản để nhận tiền, thu nợ và chia tiền nhóm. Chỉ cần số tài khoản — không cần mật khẩu ngân hàng.</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <p className="text-sm text-muted-foreground">Đang tải…</p>
        ) : accounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chưa có tài khoản nào.</p>
        ) : (
          <ul className="space-y-2">
            {accounts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-medium">
                    {a.bankName} {a.isDefault && <Badge variant="secondary">Mặc định</Badge>}
                  </p>
                  <p className="font-mono text-sm">{a.accountNumber}</p>
                  {a.accountName && <p className="text-xs text-muted-foreground">{a.accountName}</p>}
                </div>
                <div className="flex gap-1">
                  <Button size="sm" variant="outline" onClick={() => setQrFor(a)}>
                    <QrCode className="size-4" /> Tạo mã
                  </Button>
                  {!a.isDefault && (
                    <Button size="icon-sm" variant="ghost" onClick={() => makeDefault(a)} aria-label={`Đặt ${a.bankName} ${a.accountNumber} làm mặc định`}>
                      <Star className="size-4" />
                    </Button>
                  )}
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    onClick={() => setDeleting(a)}
                    aria-label={`Xoá tài khoản ${a.accountNumber}`}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Button variant="outline" onClick={() => setAdding(true)}>
          <Plus className="size-4" /> Thêm tài khoản
        </Button>
      </CardContent>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Thêm tài khoản nhận tiền</DialogTitle>
          </DialogHeader>
          <form onSubmit={add} className="space-y-4">
            <div className="space-y-1">
              <Label>Ngân hàng</Label>
              <Select value={bankBin} onValueChange={(v) => setBankBin(v)}>
                <SelectTrigger aria-label="Ngân hàng">
                  <SelectValue placeholder="Chọn ngân hàng" />
                </SelectTrigger>
                <SelectContent>
                  {banks.map((b) => (
                    <SelectItem key={b.bin} value={b.bin}>
                      {b.name} ({b.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="recv-account">Số tài khoản</Label>
              <Input id="recv-account" required inputMode="numeric" maxLength={24} value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="recv-name">Tên chủ tài khoản (tuỳ chọn)</Label>
              <Input id="recv-name" maxLength={100} value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="NGUYEN VAN A" />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAdding(false)}>
                Huỷ
              </Button>
              <Button type="submit" loading={saving}>
                Thêm
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!qrFor} onOpenChange={(o) => !o && setQrFor(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Tạo mã nhận tiền</DialogTitle>
          </DialogHeader>
          <form onSubmit={makeQr} className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="qr-amount">Số tiền (để trống = người chuyển tự nhập)</Label>
              <CurrencyInput id="qr-amount" value={qrAmount} onChange={(v) => setQrAmount(v || null)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="qr-message">Nội dung</Label>
              {/* Noi dung chuyen khoan ngan (nhieu ngan hang cat bot noi dung dai) */}
              <Input id="qr-message" maxLength={25} value={qrMessage} onChange={(e) => setQrMessage(e.target.value)} placeholder="VD: Tien an trua" />
            </div>
            <DialogFooter>
              <Button type="submit" loading={busy}>
                Tạo mã QR
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <QrDialog qr={qr} title="Mã nhận tiền" onClose={() => setQr(null)} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Xoá tài khoản nhận tiền?"
        description="Mã QR đã gửi trước đó vẫn chuyển được tiền (QR chỉ chứa số tài khoản)."
        loading={busy}
        onConfirm={remove}
      />
    </Card>
  );
}
