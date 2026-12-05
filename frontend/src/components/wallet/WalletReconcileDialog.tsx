/**
 * Hop thoai doi soat so du vi (trang Vi): nhap so du thuc te -> xem chenh lech -> chi dieu chinh so du
 * (khong tinh vao bao cao thu chi) hoac ghi chenh lech thanh 1 khoan thu / chi (co the chon danh muc).
 * Khop san thi chi ghi nhan lan doi soat. Hien 5 lan doi soat gan nhat.
 */

import { useEffect, useState } from "react";
import { Scale } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CurrencyInput } from "@/components/common/CurrencyInput";
import { categoryService, walletService, type WalletReconciliation } from "@/services/walletService";
import { cn, currencyDecimals, formatCurrency, formatDate, toISODate } from "@/lib/utils";
import type { Category, Wallet } from "@/types";
import { toastError } from "@/lib/notify";

interface Props {
  open: boolean;
  onClose: () => void;
  wallet: Wallet | null;
  onSaved: () => void;
}

/** Nhan cach xu ly cua cac lan doi soat cu */
const MODE_LABEL: Record<WalletReconciliation["mode"], string> = {
  matched: "Khớp",
  adjust: "Điều chỉnh số dư",
  transaction: "Ghi thành giao dịch",
};

/**
 * Doi soat: nhap so du thuc te (sao ke / dem tien mat) -> xem chenh lech ->
 * chon chi dieu chinh so du hoac ghi thanh giao dich (co danh muc).
 */
export function WalletReconcileDialog({ open, onClose, wallet, onSaved }: Props) {
  const [actual, setActual] = useState<number>(0);
  const [mode, setMode] = useState<"adjust" | "transaction">("adjust");
  const [categoryId, setCategoryId] = useState<string>("none");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(toISODate(new Date()));
  const [categories, setCategories] = useState<Category[]>([]);
  const [history, setHistory] = useState<WalletReconciliation[]>([]);
  const [saving, setSaving] = useState(false);

  const current = Number(wallet?.balance || 0);
  // Chenh lech lam tron 2 chu so le (tranh sai so so thuc); duong -> ghi thu, am -> ghi chi
  const diff = Math.round((actual - current) * 100) / 100;
  const diffType = diff > 0 ? "income" : "expense";
  const decimals = currencyDecimals(wallet?.currency);

  // Moi lan mo: so du thuc te mac dinh = so du tren app, tai lich su doi soat
  useEffect(() => {
    if (!open || !wallet) return;
    setActual(Number(wallet.balance || 0));
    setMode("adjust");
    setCategoryId("none");
    setNote("");
    setDate(toISODate(new Date()));
    walletService
      .reconciliations(wallet.id)
      .then(setHistory)
      .catch(() => setHistory([]));
  }, [open, wallet]);

  // Chon "ghi thanh giao dich": tai danh muc dung loai (thu neu thieu tien tren app, chi neu du)
  useEffect(() => {
    if (!open || mode !== "transaction" || diff === 0) return;
    categoryService
      .list(diffType)
      .then(setCategories)
      .catch(() => setCategories([]));
    setCategoryId("none");
  }, [open, mode, diffType, diff === 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // API tra ve moi danh muc (ca con) o cap ngoai cung -> khong can trai phang
  const flatCategories = categories;

  const submit = async () => {
    if (!wallet) return;
    setSaving(true);
    try {
      const result = await walletService.reconcile(wallet.id, {
        actualBalance: actual,
        mode,
        categoryId: mode === "transaction" && categoryId !== "none" ? Number(categoryId) : null,
        note: note.trim() || null,
        date,
      });
      toast.success(result.message);
      onSaved();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  // Chua chon vi -> khong ve gi (hook o tren van chay du, dung luat hook)
  if (!wallet) return null;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scale className="size-5" /> Đối soát ví "{wallet.name}"
          </DialogTitle>
          <DialogDescription>
            Nhập số dư thực tế (theo sao kê ngân hàng hoặc tiền mặt đang có) để sửa chênh lệch.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg border p-3">
              <div className="text-muted-foreground">Số dư trên app</div>
              <div className="mt-1 text-lg font-semibold">{formatCurrency(current, wallet.currency)}</div>
            </div>
            <div className={cn("rounded-lg border p-3", diff > 0 && "border-emerald-500/40", diff < 0 && "border-red-500/40")}>
              <div className="text-muted-foreground">Chênh lệch</div>
              <div className={cn("mt-1 text-lg font-semibold", diff > 0 && "text-emerald-600", diff < 0 && "text-red-600")}>
                {diff > 0 ? "+" : ""}
                {formatCurrency(diff, wallet.currency)}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reconcile-actual">Số dư thực tế</Label>
            <CurrencyInput
              id="reconcile-actual"
              value={actual}
              onChange={setActual}
              decimals={decimals}
              // Vi the tin dung / vi no co the am
              allowNegative
              className="text-lg font-semibold"
            />
          </div>

          {diff !== 0 && (
            <div className="space-y-2">
              <Label>Xử lý chênh lệch</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    ["adjust", "Chỉ điều chỉnh số dư", "Không tính vào báo cáo thu chi"],
                    ["transaction", `Ghi thành khoản ${diff > 0 ? "thu" : "chi"}`, "Ví dụ quên ghi một khoản chi"],
                  ] as const
                ).map(([value, title, hint]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setMode(value)}
                    className={cn(
                      "rounded-lg border p-3 text-left text-sm transition-colors",
                      mode === value ? "border-primary bg-primary/5" : "hover:bg-muted"
                    )}
                  >
                    <div className="font-medium">{title}</div>
                    <div className="text-xs text-muted-foreground">{hint}</div>
                  </button>
                ))}
              </div>
              {mode === "transaction" && (
                <Select value={categoryId} onValueChange={setCategoryId}>
                  <SelectTrigger aria-label="Danh mục">
                    <SelectValue placeholder="Danh mục (tuỳ chọn)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Không chọn danh mục</SelectItem>
                    {flatCategories.map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        {c.parentId ? "— " : ""}
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="reconcile-date">Ngày đối soát</Label>
              <Input id="reconcile-date" type="date" value={date} max={toISODate(new Date())} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reconcile-note">Ghi chú</Label>
              <Textarea id="reconcile-note" rows={1} value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: theo sao kê 30/11" />
            </div>
          </div>

          {history.length > 0 && (
            <div className="space-y-1">
              <div className="text-xs font-medium text-muted-foreground">Lần đối soát gần đây</div>
              <ul className="max-h-32 space-y-1 overflow-y-auto text-xs">
                {history.slice(0, 5).map((h) => (
                  <li key={h.id} className="flex justify-between gap-2 rounded bg-muted/50 px-2 py-1">
                    <span>
                      {formatDate(h.reconciledAt)} · {MODE_LABEL[h.mode]}
                    </span>
                    <span className={cn(Number(h.difference) > 0 && "text-emerald-600", Number(h.difference) < 0 && "text-red-600")}>
                      {Number(h.difference) > 0 ? "+" : ""}
                      {formatCurrency(h.difference, wallet.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={submit} loading={saving}>
            {diff === 0 ? "Xác nhận đã khớp" : "Đối soát"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
