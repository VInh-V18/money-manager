/**
 * Hop thoai "Chia hoa don" (trang No): minh tra ca hoa don tu 1 vi (ghi 1 giao dich chi),
 * moi nguoi cung chia thanh 1 khoan cho vay trong muc No, kem ma VietQR de ho chuyen tra.
 * Chia deu (phan le minh chiu) hoac tu nhap tung phan (tong cac phan phai bang hoa don).
 */

import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CurrencyInput } from "@/components/common/CurrencyInput";
import { vietQrService, type BillSplit } from "@/services/vietQrService";
import { categoryService, walletService } from "@/services/walletService";
import { formatCurrency, toISODate } from "@/lib/utils";
import type { Category, Wallet } from "@/types";
import { toastError } from "@/lib/notify";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (split: BillSplit) => void;
}

interface Person {
  name: string;
  amount: number | null;
}

// Gia tri "chua phan loai" cho Select (Radix khong cho gia tri rong)
const NO_CATEGORY = "none";

/** Chia deu theo dong (VND): phan le nguoi tra hoa don chiu - giong backend */
const previewEqual = (total: number, people: number, includeMe: boolean) => {
  // So phan = so nguoi cung chia (+1 neu tinh ca minh); moi nguoi lay phan nguyen, phan du minh chiu
  const n = people + (includeMe ? 1 : 0);
  if (!total || !n) return { each: 0, mine: 0 };
  const each = Math.floor(total / n);
  return { each, mine: includeMe ? total - each * people : 0 };
};

export function BillSplitDialog({ open, onOpenChange, onCreated }: Props) {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [title, setTitle] = useState("");
  const [total, setTotal] = useState<number | null>(null);
  const [walletId, setWalletId] = useState("");
  const [categoryId, setCategoryId] = useState(NO_CATEGORY);
  const [date, setDate] = useState(toISODate(new Date()));
  const [includeMe, setIncludeMe] = useState(true);
  const [mode, setMode] = useState<"equal" | "custom">("equal");
  const [myShare, setMyShare] = useState<number | null>(null);
  const [people, setPeople] = useState<Person[]>([{ name: "", amount: null }]);
  const [saving, setSaving] = useState(false);

  // Moi lan mo: xoa form, tai vi dang hoat dong + danh muc chi (giu vi da chon lan truoc)
  useEffect(() => {
    if (!open) return;
    setTitle("");
    setTotal(null);
    setDate(toISODate(new Date()));
    setIncludeMe(true);
    setMode("equal");
    setMyShare(null);
    setPeople([{ name: "", amount: null }]);
    setCategoryId(NO_CATEGORY);
    Promise.all([walletService.list(), categoryService.list("expense")])
      .then(([w, c]) => {
        const active = w.wallets.filter((x) => x.isActive);
        setWallets(active);
        setCategories(c);
        setWalletId((cur) => cur || (active[0] ? String(active[0].id) : ""));
      })
      .catch((err) => toastError(err));
  }, [open]);

  // Chi tinh dong da nhap ten; equal = xem truoc chia deu; customSum = tong khi tu nhap
  const named = people.filter((p) => p.name.trim());
  const equal = useMemo(() => previewEqual(total || 0, named.length, includeMe), [total, named.length, includeMe]);
  const customSum = named.reduce((s, p) => s + (p.amount || 0), 0) + (includeMe ? myShare || 0 : 0);

  // Sua 1 dong nguoi cung chia
  const setPerson = (i: number, patch: Partial<Person>) => setPeople((list) => list.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  // Kiem tra (co tong, co nguoi, tu nhap thi tong phai khop) roi gui; backend tao giao dich chi + cac khoan no
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!total) return toast.error("Nhập tổng hoá đơn");
    if (!named.length) return toast.error("Thêm ít nhất một người cùng chia");
    if (mode === "custom" && customSum !== total) return toast.error(`Tổng các phần ${formatCurrency(customSum)} chưa bằng hoá đơn ${formatCurrency(total)}`);
    setSaving(true);
    try {
      const split = await vietQrService.createSplit({
        title: title.trim(),
        totalAmount: total,
        walletId: Number(walletId),
        categoryId: categoryId === NO_CATEGORY ? null : Number(categoryId),
        splitDate: date,
        mode,
        includeMe,
        // Chia deu: backend tu tinh phan cua minh
        myShare: mode === "custom" && includeMe ? myShare || 0 : null,
        participants: named.map((p) => ({ name: p.name.trim(), ...(mode === "custom" ? { amount: p.amount || 0 } : {}) })),
      });
      toast.success(`Đã chia tiền cho ${split.participants.length} người`);
      onOpenChange(false);
      onCreated(split);
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Chia hoá đơn</DialogTitle>
          <DialogDescription>Bạn trả cả hoá đơn; mỗi người còn lại thành một khoản nợ kèm mã VietQR để chuyển trả.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2 space-y-1">
              <Label htmlFor="split-title">Hoá đơn</Label>
              <Input id="split-title" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Lẩu tối thứ Sáu" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="split-total">Tổng tiền</Label>
              <CurrencyInput id="split-total" value={total} onChange={(v) => setTotal(v || null)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="split-date">Ngày</Label>
              <Input id="split-date" type="date" value={date} max={toISODate(new Date())} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Trả từ ví</Label>
              <Select value={walletId} onValueChange={(v) => setWalletId(v)}>
                <SelectTrigger aria-label="Trả từ ví">
                  <SelectValue placeholder="Chọn ví" />
                </SelectTrigger>
                <SelectContent>
                  {wallets.map((w) => (
                    <SelectItem key={w.id} value={String(w.id)}>
                      {w.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Danh mục</Label>
              <Select value={categoryId} onValueChange={(v) => setCategoryId(v)}>
                <SelectTrigger aria-label="Danh mục">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_CATEGORY}>Chưa phân loại</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4" checked={includeMe} onChange={(e) => setIncludeMe(e.target.checked)} />
              Tính cả phần của tôi
            </label>
            <div className="inline-flex rounded-lg bg-muted p-1" role="group" aria-label="Cách chia">
              {(["equal", "custom"] as const).map((m) => (
                <button
                  type="button"
                  key={m}
                  onClick={() => setMode(m)}
                  aria-pressed={mode === m}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${mode === m ? "bg-background shadow-sm" : "text-muted-foreground"}`}
                >
                  {m === "equal" ? "Chia đều" : "Tự nhập"}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label>Người cùng chia</Label>
            {people.map((p, i) => (
              <div key={i} className="grid grid-cols-[1fr_auto_auto] items-center gap-2">
                <Input aria-label={`Tên người ${i + 1}`} placeholder="Tên" maxLength={150} value={p.name} onChange={(e) => setPerson(i, { name: e.target.value })} />
                {mode === "custom" ? (
                  <CurrencyInput aria-label={`Phần của người ${i + 1}`} className="w-32" value={p.amount} onChange={(v) => setPerson(i, { amount: v || null })} />
                ) : (
                  <span className="w-32 text-right text-sm text-muted-foreground">{p.name.trim() && equal.each ? formatCurrency(equal.each) : ""}</span>
                )}
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Bỏ người ${i + 1}`}
                  disabled={people.length === 1}
                  onClick={() => setPeople((list) => list.filter((_, j) => j !== i))}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            <Button type="button" variant="ghost" size="sm" onClick={() => setPeople((list) => [...list, { name: "", amount: null }])} disabled={people.length >= 30}>
              <Plus className="size-4" /> Thêm người
            </Button>
            {includeMe && (
              <div className="flex items-center justify-between rounded-md bg-muted/60 px-3 py-2 text-sm">
                <span>Phần của tôi</span>
                {mode === "custom" ? (
                  <CurrencyInput aria-label="Phần của tôi" className="w-32" value={myShare} onChange={(v) => setMyShare(v || null)} />
                ) : (
                  <span className="font-medium">{formatCurrency(equal.mine)}</span>
                )}
              </div>
            )}
            {mode === "custom" && total ? (
              <p className={`text-xs ${customSum === total ? "text-muted-foreground" : "text-destructive"}`} role="status">
                Đã chia {formatCurrency(customSum)} / {formatCurrency(total)}
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Huỷ
            </Button>
            <Button type="submit" loading={saving}>
              Chia tiền
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
