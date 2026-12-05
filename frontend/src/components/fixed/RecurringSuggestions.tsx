/**
 * The goi y o dau trang Chi co dinh: backend do lich su giao dich tim khoan lap lai deu dan
 * (cung mo ta, >= 3 lan, deu dan theo tuan / 2 tuan / thang, so tien on dinh) -> "Theo doi" de tao khoan chi co dinh, hoac bo qua.
 * Khong co goi y nao thi khong hien gi.
 */

import { useCallback, useEffect, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { fixedExpenseService, type RecurringSuggestion } from "@/services/moduleServices";
import { formatCurrency, formatDate } from "@/lib/utils";
import { toastError } from "@/lib/notify";

/**
 * Goi y khoan chi lap lai phat hien tu lich su (vd Netflix moi thang) ->
 * 1 cham de theo doi thanh khoan chi co dinh (mac dinh chi nhac, khong tu tru).
 */
export function RecurringSuggestions({ onCreated }: { onCreated: () => void }) {
  const [items, setItems] = useState<RecurringSuggestion[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    fixedExpenseService
      .suggestions()
      .then(setItems)
      // Goi y chi la phu: loi thi an the, khong bao loi
      .catch(() => setItems([]));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!items.length) return null;

  // Tao khoan chi co dinh tu goi y roi bao trang cha tai lai danh sach
  const accept = async (s: RecurringSuggestion) => {
    setBusy(s.key);
    try {
      await fixedExpenseService.acceptSuggestion(s.key);
      toast.success(`Đã thêm "${s.name}" vào chi cố định (chỉ nhắc trước hạn, không tự trừ tiền)`);
      setItems((list) => list.filter((x) => x.key !== s.key));
      onCreated();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  };

  // Bo qua: backend ghi nho de khong goi y lai khoan nay
  const dismiss = async (s: RecurringSuggestion) => {
    setBusy(s.key);
    try {
      await fixedExpenseService.dismissSuggestion(s.key);
      setItems((list) => list.filter((x) => x.key !== s.key));
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="mb-4 border-primary/30 bg-primary/5">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Sparkles className="size-4 text-primary" /> Có vẻ đây là các khoản định kỳ
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {/* Toi da 5 goi y; nut "Theo doi" khoa khi chua xac dinh duoc vi */}
        {items.slice(0, 5).map((s) => (
          <div key={s.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background p-3">
            <div className="min-w-0">
              <div className="font-medium">{s.name}</div>
              <div className="text-xs text-muted-foreground">
                {formatCurrency(s.amount, s.currency)} {s.frequencyLabel} · {s.occurrences} lần gần đây
                {s.walletName ? ` · ví ${s.walletName}` : ""} · dự kiến kỳ tới {formatDate(s.nextExpectedDate)}
              </div>
            </div>
            <div className="flex gap-1">
              <Button size="sm" onClick={() => accept(s)} loading={busy === s.key} disabled={busy !== null || !s.walletId}>
                Theo dõi
              </Button>
              <Button size="icon-sm" variant="ghost" onClick={() => dismiss(s)} disabled={busy !== null} title="Bỏ qua" aria-label={`Bỏ qua ${s.name}`}>
                <X className="size-4" />
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
