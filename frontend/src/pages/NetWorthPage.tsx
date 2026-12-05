/**
 * Trang Tai san rong (/net-worth): tai san rong = so du vi + tai san ngoai vi (nha, xe, vang...) + khoan cho vay
 * chua thu - khoan vay ngoai vi - no chua tra trong muc No. Hien so hien tai va thay doi so voi thang truoc,
 * bieu do theo thang, co cau theo nhom, them / sua / xoa tai san va khoan vay; nhac muc lau khong cap nhat gia tri.
 * So lieu tinh o backend theo tien te chinh (loai tien chua co ty gia thi chua tinh duoc, co canh bao).
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Landmark, Plus, Pencil, Trash2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/common/PageHeader";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { CurrencyInput } from "@/components/common/CurrencyInput";
import {
  ASSET_CATEGORIES,
  CATEGORY_LABEL,
  LIABILITY_CATEGORIES,
  netWorthService,
  type NetWorthCategory,
  type NetWorthItem,
  type NetWorthKind,
  type NetWorthOverview,
} from "@/services/netWorthService";
import { cn, formatCurrency, formatDate, formatCompact } from "@/lib/utils";
import { toastError } from "@/lib/notify";

/** Du lieu form them / sua 1 tai san / khoan vay */
interface FormState {
  kind: NetWorthKind;
  category: NetWorthCategory;
  name: string;
  value: number | null;
  currency: string;
  note: string;
}

// Gia tri khong cap nhat qua 90 ngay -> nhac cap nhat lai
const STALE_DAYS = 90;

/** Tai san rong: tong quan, bieu do theo thang, tai san / khoan vay ngoai vi */
export default function NetWorthPage() {
  const [data, setData] = useState<NetWorthOverview | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<NetWorthItem | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<NetWorthItem | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await netWorthService.overview());
    } catch (err) {
      toastError(err);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const currency = data?.current.currency ?? "VND";
  const assets = useMemo(() => (data?.items ?? []).filter((i) => i.kind === "asset"), [data]);
  const liabilities = useMemo(() => (data?.items ?? []).filter((i) => i.kind === "liability"), [data]);
  // Chenh lech tai san rong giua 2 thang gan nhat (can it nhat 2 diem lich su)
  const change = useMemo(() => {
    const h = data?.history ?? [];
    if (h.length < 2) return null;
    return h[h.length - 1].netWorth - h[h.length - 2].netWorth;
  }, [data]);

  // Mo form: item = null -> them moi (nhom mac dinh: bat dong san / vay mua nha), co item -> sua
  const openForm = (kind: NetWorthKind, item: NetWorthItem | null = null) => {
    setEditing(item);
    setForm(
      item
        ? { kind: item.kind, category: item.category, name: item.name, value: item.value, currency: item.currency, note: item.note ?? "" }
        : { kind, category: kind === "asset" ? "real_estate" : "mortgage", name: "", value: null, currency, note: "" }
    );
    setFormOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const body = { category: form.category, name: form.name.trim(), value: form.value ?? 0, currency: form.currency, note: form.note.trim() || null };
      if (editing) await netWorthService.update(editing.id, body);
      else await netWorthService.create({ kind: form.kind, ...body });
      toast.success(editing ? "Đã cập nhật" : "Đã thêm");
      setFormOpen(false);
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await netWorthService.remove(deleting.id);
      setDeleting(null);
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  // Muc dang dung ma gia tri da cu
  const stale = (item: NetWorthItem) =>
    item.isActive && item.valueUpdatedAt && Date.now() - new Date(item.valueUpdatedAt).getTime() > STALE_DAYS * 86400_000;

  // The danh sach tai san hoac khoan vay (dung chung cho 2 cot)
  const renderItems = (list: NetWorthItem[], kind: NetWorthKind) => (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">{kind === "asset" ? "Tài sản ngoài ví" : "Khoản vay"}</CardTitle>
        <Button size="sm" variant="outline" onClick={() => openForm(kind)}>
          <Plus className="size-4" /> Thêm
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        {list.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">
            {kind === "asset" ? "Nhà, xe, vàng, cổ phiếu, sổ tiết kiệm… không nằm trong ví." : "Vay mua nhà, vay mua xe, dư nợ thẻ tín dụng…"}
          </p>
        ) : (
          <ul className="divide-y">
            {list.map((item) => (
              <li key={item.id} className={cn("flex items-center justify-between gap-3 px-6 py-3", !item.isActive && "opacity-50")}>
                <div className="min-w-0">
                  <p className="font-medium">{item.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {CATEGORY_LABEL[item.category]}
                    {item.valueUpdatedAt ? ` · cập nhật ${formatDate(item.valueUpdatedAt)}` : ""}
                    {stale(item) ? " · nên cập nhật lại giá trị" : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <span className={cn("font-semibold", kind === "liability" && "text-destructive")}>{formatCurrency(item.value, item.currency)}</span>
                  <Button size="icon-sm" variant="ghost" onClick={() => openForm(kind, item)} aria-label={`Sửa ${item.name}`}>
                    <Pencil className="size-4" />
                  </Button>
                  <Button size="icon-sm" variant="ghost" className="text-destructive" onClick={() => setDeleting(item)} aria-label={`Xoá ${item.name}`}>
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );

  const c = data?.current;
  return (
    <div>
      <PageHeader title="Tài sản ròng" description="Bạn thực sự có bao nhiêu: mọi tài sản trừ mọi khoản nợ" />
      {!c ? (
        <Card>
          <CardContent className="p-8">Đang tải…</CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <Card>
            <CardContent className="grid gap-6 p-6 lg:grid-cols-[1fr_2fr]">
              <div className="space-y-3">
                <div>
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Landmark className="size-4" /> Tài sản ròng
                  </p>
                  <p className={cn("text-3xl font-bold", c.netWorth < 0 && "text-destructive")}>{formatCurrency(c.netWorth, currency)}</p>
                  {change !== null && (
                    <p className={cn("text-sm", change >= 0 ? "text-success" : "text-destructive")}>
                      {change >= 0 ? "▲" : "▼"} {formatCurrency(Math.abs(change), currency)} so với tháng trước
                    </p>
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <dt className="text-muted-foreground">Số dư các ví</dt>
                  <dd className="text-right">{formatCurrency(c.wallets, currency)}</dd>
                  <dt className="text-muted-foreground">Tài sản ngoài ví</dt>
                  <dd className="text-right">{formatCurrency(c.assets, currency)}</dd>
                  <dt className="text-muted-foreground">Người khác nợ tôi</dt>
                  <dd className="text-right">{formatCurrency(c.receivables, currency)}</dd>
                  <dt className="text-muted-foreground">Khoản vay</dt>
                  <dd className="text-right text-destructive">−{formatCurrency(c.liabilities, currency)}</dd>
                  <dt className="text-muted-foreground">Tôi đang nợ</dt>
                  <dd className="text-right text-destructive">−{formatCurrency(c.payables, currency)}</dd>
                </dl>
                {c.unconverted.length > 0 && (
                  <p className="flex items-center gap-1 text-xs text-warning">
                    <AlertTriangle className="size-3.5" /> Chưa có tỷ giá cho {c.unconverted.join(", ")} — chưa tính vào tổng.
                  </p>
                )}
              </div>
              <div className="h-64" aria-label="Biểu đồ tài sản ròng theo tháng" role="img">
                {data.history.length < 2 ? (
                  <p className="flex h-full items-center justify-center text-sm text-muted-foreground">Biểu đồ hiện từ tháng thứ hai — giá trị được chốt mỗi tháng.</p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.history} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="nwFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                          <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                      <XAxis dataKey="month" tickFormatter={(m: string) => `${m.slice(5)}/${m.slice(2, 4)}`} fontSize={12} />
                      <YAxis tickFormatter={formatCompact} fontSize={12} width={56} />
                      <Tooltip
                        formatter={(v: number, name: string) => [formatCurrency(v, currency), name === "netWorth" ? "Tài sản ròng" : name === "totalAssets" ? "Tổng tài sản" : "Tổng nợ"]}
                        labelFormatter={(m: string) => `Tháng ${m.slice(5)}/${m.slice(0, 4)}`}
                      />
                      <Area type="monotone" dataKey="netWorth" stroke="hsl(var(--primary))" fill="url(#nwFill)" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            {renderItems(assets, "asset")}
            {renderItems(liabilities, "liability")}
          </div>
          {Object.keys(c.byCategory).length > 0 && (
            <div className="flex flex-wrap gap-2">
              {(Object.entries(c.byCategory) as Array<[NetWorthCategory, number]>).map(([cat, v]) => (
                <Badge key={cat} variant="outline">
                  {CATEGORY_LABEL[cat]}: {formatCurrency(v, currency)}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Cập nhật" : form?.kind === "liability" ? "Thêm khoản vay" : "Thêm tài sản"}</DialogTitle>
          </DialogHeader>
          {form && (
            <form onSubmit={save} className="space-y-4">
              <div className="space-y-1">
                <Label>Nhóm</Label>
                <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v as NetWorthCategory })}>
                  <SelectTrigger aria-label="Nhóm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(form.kind === "asset" ? ASSET_CATEGORIES : LIABILITY_CATEGORIES).map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {CATEGORY_LABEL[cat]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="nw-name">Tên</Label>
                <Input id="nw-name" required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="VD: Căn hộ Cầu Giấy" />
              </div>
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <div className="space-y-1">
                  <Label htmlFor="nw-value">{form.kind === "asset" ? "Giá trị hiện tại" : "Dư nợ còn lại"}</Label>
                  <CurrencyInput id="nw-value" value={form.value} onChange={(v) => setForm({ ...form, value: v })} decimals={form.currency === "VND" ? 0 : 2} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="nw-currency">Tiền tệ</Label>
                  <Input
                    id="nw-currency"
                    className="w-20 uppercase"
                    maxLength={3}
                    value={form.currency}
                    onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="nw-note">Ghi chú</Label>
                <Input id="nw-note" maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                  Huỷ
                </Button>
                <Button type="submit" loading={saving}>
                  {editing ? "Lưu" : "Thêm"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Xoá "${deleting?.name}"?`}
        description="Lịch sử các tháng trước giữ nguyên."
        loading={busy}
        onConfirm={remove}
      />
    </div>
  );
}
