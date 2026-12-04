import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { categoryService, walletService } from "@/services/walletService";
import { importService, type StatementPreview, type StatementRow } from "@/services/importService";
import { getErrorMessage } from "@/lib/axios";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import type { Category, Wallet } from "@/types";

const SOURCE_LABEL: Record<string, string> = { history: "Theo lịch sử", rule: "Theo từ khoá", ai: "AI gợi ý" };

interface Props {
  open: boolean;
  onClose: () => void;
}

/**
 * Nhap sao ke: chon vi + file -> xem truoc (goi y danh muc, danh dau trung) ->
 * bo chon / sua danh muc -> nhap.
 */
export function StatementImportDialog({ open, onClose }: Props) {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [walletId, setWalletId] = useState<number>(0);
  const [file, setFile] = useState<File | null>(null);
  const [useAi, setUseAi] = useState(true);
  const [preview, setPreview] = useState<StatementPreview | null>(null);
  const [rows, setRows] = useState<StatementRow[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPreview(null);
    setRows([]);
    setFile(null);
    walletService
      .list()
      .then(({ wallets: list }) => {
        const active = list.filter((w) => w.isActive);
        setWallets(active);
        setWalletId((id) => id || active[0]?.id || 0);
      })
      .catch(() => setWallets([]));
    categoryService
      .list()
      .then((list) => setCategories(list.flatMap((c) => [c, ...(c.children || [])])))
      .catch(() => setCategories([]));
  }, [open]);

  const selected = rows.filter((r) => r.selected);
  const totals = useMemo(
    () =>
      selected.reduce(
        (acc, r) => {
          acc[r.type] += r.amount;
          return acc;
        },
        { income: 0, expense: 0 }
      ),
    [selected]
  );

  const read = async () => {
    if (!file || !walletId) return;
    setBusy(true);
    try {
      const data = await importService.previewStatement(file, walletId, useAi);
      setPreview(data);
      setRows(data.rows);
      toast.success(`${data.bankLabel}: đọc được ${data.stats.total} giao dịch`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    if (!preview || !selected.length) return;
    setBusy(true);
    try {
      const result = await importService.commitStatement(walletId, preview.bank, selected);
      toast.success(result.message);
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const update = (index: number, patch: Partial<StatementRow>) =>
    setRows((list) => list.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-5" /> Nhập sao kê ngân hàng / ví
          </DialogTitle>
          <DialogDescription>
            Hỗ trợ file .csv / .xlsx tải từ Vietcombank, Techcombank, MB, MoMo và các ngân hàng khác có cột Ngày, Số tiền, Nội dung.
          </DialogDescription>
        </DialogHeader>

        {!preview ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Ghi vào ví</Label>
                <Select value={String(walletId || "")} onValueChange={(v) => setWalletId(Number(v))}>
                  <SelectTrigger aria-label="Ví nhận giao dịch">
                    <SelectValue placeholder="Chọn ví" />
                  </SelectTrigger>
                  <SelectContent>
                    {wallets.map((w) => (
                      <SelectItem key={w.id} value={String(w.id)}>
                        {w.name} ({w.currency || "VND"})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="statement-file">File sao kê</Label>
                <Input id="statement-file" type="file" accept=".csv,.xlsx" onChange={(e) => setFile(e.target.files?.[0] || null)} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} className="size-4" />
              Dùng AI phân loại các khoản chưa nhận ra danh mục
            </label>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="font-medium">{preview.bankLabel}</span>
              <span>Đã chọn {selected.length}/{rows.length}</span>
              <span className="text-emerald-600">+{formatCurrency(totals.income, preview.currency)}</span>
              <span className="text-red-600">-{formatCurrency(totals.expense, preview.currency)}</span>
              {preview.stats.duplicates > 0 && (
                <span className="text-amber-600">{preview.stats.duplicates} dòng có vẻ đã ghi (bỏ chọn sẵn)</span>
              )}
              <span className="ml-auto flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => setRows((l) => l.map((r) => ({ ...r, selected: true })))}>
                  Chọn hết
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRows((l) => l.map((r) => ({ ...r, selected: false })))}>
                  Bỏ chọn
                </Button>
              </span>
            </div>
            <div className="max-h-[50vh] overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2" />
                    <th className="p-2">Ngày</th>
                    <th className="p-2">Nội dung</th>
                    <th className="p-2 text-right">Số tiền</th>
                    <th className="p-2">Danh mục</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={`${r.line}-${i}`} className={cn("border-t align-top", !r.selected && "opacity-50")}>
                      <td className="p-2">
                        <input
                          type="checkbox"
                          className="size-4"
                          checked={r.selected}
                          onChange={(e) => update(i, { selected: e.target.checked })}
                          aria-label={`Chọn dòng ${r.line}`}
                        />
                      </td>
                      <td className="whitespace-nowrap p-2">{formatDate(r.date)}</td>
                      <td className="p-2">
                        <div className="line-clamp-2">{r.description || "—"}</div>
                        <div className="mt-0.5 flex flex-wrap gap-1 text-[11px] text-muted-foreground">
                          {r.reference && <span>#{r.reference}</span>}
                          {r.duplicateOfId && <span className="rounded bg-amber-500/15 px-1 text-amber-700">Đã có</span>}
                        </div>
                      </td>
                      <td className={cn("whitespace-nowrap p-2 text-right font-medium", r.type === "income" ? "text-emerald-600" : "text-red-600")}>
                        {r.type === "income" ? "+" : "-"}
                        {formatCurrency(r.amount, preview.currency)}
                      </td>
                      <td className="min-w-40 p-2">
                        <Select
                          value={r.categoryId ? String(r.categoryId) : "none"}
                          onValueChange={(v) => update(i, { categoryId: v === "none" ? null : Number(v), categorySource: null })}
                        >
                          <SelectTrigger className="h-8 text-xs" aria-label={`Danh mục dòng ${r.line}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">Chưa phân loại</SelectItem>
                            {categories
                              .filter((c) => c.type === r.type)
                              .map((c) => (
                                <SelectItem key={c.id} value={String(c.id)}>
                                  {c.parentId ? "— " : ""}
                                  {c.name}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                        {r.categorySource && (
                          <div className="mt-0.5 text-[11px] text-muted-foreground">{SOURCE_LABEL[r.categorySource]}</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <DialogFooter>
          {preview && (
            <Button variant="outline" onClick={() => setPreview(null)} disabled={busy}>
              Chọn file khác
            </Button>
          )}
          {!preview ? (
            <Button onClick={read} loading={busy} disabled={!file || !walletId}>
              <Upload className="size-4" /> Đọc sao kê
            </Button>
          ) : (
            <Button onClick={commit} loading={busy} disabled={!selected.length}>
              Nhập {selected.length} giao dịch
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
