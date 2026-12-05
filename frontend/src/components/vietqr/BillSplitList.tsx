/**
 * Danh sach "Chia tien gan day" trong trang No: tien do thu tien tung lan chia, tung nguoi da tra chua,
 * nut QR (ma VietQR rieng cho tung khoan no de nguoi do chuyen tra). Khong co lan chia nao thi khong hien gi.
 */

import { useState } from "react";
import { QrCode, Trash2, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/avatar";
import { Progress } from "@/components/ui/progress";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { QrDialog } from "./QrDialog";
import { vietQrService, type BillSplit, type BillSplitParticipant, type VietQr } from "@/services/vietQrService";
import { formatCurrency, formatDate } from "@/lib/utils";
import { toastError } from "@/lib/notify";

interface Props {
  splits: BillSplit[];
  onChanged: () => void;
}

export function BillSplitList({ splits, onChanged }: Props) {
  const [qr, setQr] = useState<{ data: VietQr; name: string } | null>(null);
  const [loadingQr, setLoadingQr] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<BillSplit | null>(null);
  const [busy, setBusy] = useState(false);

  // Tao ma VietQR cho khoan no cua 1 nguoi (so tien con lai + ma noi dung de doi chieu)
  const showQr = async (p: BillSplitParticipant) => {
    setLoadingQr(p.debtId);
    try {
      setQr({ data: await vietQrService.debtQr(p.debtId), name: p.name });
    } catch (err) {
      toastError(err);
    } finally {
      setLoadingQr(null);
    }
  };

  // Xoa ca lan chia (giao dich chi + cac khoan no); chi cho phep khi chua thu duoc dong nao
  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await vietQrService.removeSplit(deleting);
      toast.success("Đã xoá lần chia tiền");
      setDeleting(null);
      onChanged();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  if (!splits.length) return null;
  return (
    <section className="mt-8" aria-labelledby="bill-splits-heading">
      <h2 id="bill-splits-heading" className="mb-3 text-lg font-semibold">
        Chia tiền gần đây
      </h2>
      <div className="grid gap-4 md:grid-cols-2">
        {splits.map((s) => (
          <Card key={s.id}>
            <CardContent className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold">{s.title}</h3>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(s.splitDate)} · tổng {formatCurrency(s.totalAmount)}
                    {s.myShare ? ` · phần tôi ${formatCurrency(s.myShare)}` : ""}
                  </p>
                </div>
                {/* Da thu du -> nhan "Da thu du"; chua ai tra -> cho xoa; da thu 1 phan -> khong cho xoa */}
                {s.settled ? (
                  <Badge variant="success" className="gap-1">
                    <CheckCircle2 className="size-3" /> Đã thu đủ
                  </Badge>
                ) : s.collected === 0 ? (
                  <Button size="icon-sm" variant="ghost" className="text-destructive" onClick={() => setDeleting(s)} aria-label={`Xoá lần chia tiền ${s.title}`}>
                    <Trash2 className="size-4" />
                  </Button>
                ) : null}
              </div>
              <div>
                <div className="mb-1 flex justify-between text-sm">
                  <span>Đã thu {formatCurrency(s.collected)}</span>
                  <span className="text-muted-foreground">/ {formatCurrency(s.owed)}</span>
                </div>
                <Progress value={s.owed ? (s.collected / s.owed) * 100 : 100} indicatorClassName={s.settled ? "bg-success" : ""} />
              </div>
              <ul className="divide-y text-sm">
                {s.participants.map((p) => (
                  <li key={p.debtId} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="min-w-0 truncate">
                      {p.name}{" "}
                      <span className="text-muted-foreground">
                        {formatCurrency(p.amount)}
                        {p.paidAmount > 0 && p.status !== "paid" ? ` · đã trả ${formatCurrency(p.paidAmount)}` : ""}
                      </span>
                    </span>
                    {p.status === "paid" ? (
                      <Badge variant="success">Đã trả</Badge>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => showQr(p)} loading={loadingQr === p.debtId} aria-label={`Mã QR cho ${p.name}`}>
                        <QrCode className="size-4" /> QR
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>
      <QrDialog qr={qr?.data ?? null} title={qr ? `${qr.name} chuyển trả` : undefined} onClose={() => setQr(null)} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Xoá lần chia tiền?"
        description="Xoá giao dịch chi và các khoản nợ của lần chia này (chưa ai trả)."
        loading={busy}
        onConfirm={remove}
      />
    </section>
  );
}
