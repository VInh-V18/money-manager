/**
 * Hop thoai hien ma VietQR (dung chung: nhan tien, thu no, chia hoa don): anh QR, thong tin tai khoan,
 * tai anh, chia se (Web Share API: Zalo, Messenger...) hoac sao chep thong tin chuyen khoan.
 */

import { Copy, Download, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/utils";
import type { VietQr } from "@/services/vietQrService";

interface Props {
  qr: VietQr | null;
  title?: string;
  onClose: () => void;
}

/** data:image/png;base64,... -> File (khong dung fetch: CSP connect-src khong cho data:) */
const dataUrlToFile = (dataUrl: string, name: string) => {
  const [head, base64 = ""] = dataUrl.split(",");
  const type = head.match(/^data:([^;]+)/)?.[1] || "image/png";
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return new File([bytes], name, { type });
};

/** Ma VietQR: quet bang app ngan hang bat ky; tai anh / chia se de gui qua Zalo, Messenger... */
export function QrDialog({ qr, title = "Mã VietQR", onClose }: Props) {
  const fileName = `vietqr-${qr?.amount ?? "nhan-tien"}.png`;
  // Thong tin chuyen khoan dang chu (de chia se / sao chep khi khong gui duoc anh)
  const summary = qr
    ? [
        `${qr.account.bankName} · ${qr.account.accountNumber}${qr.account.accountName ? ` · ${qr.account.accountName}` : ""}`,
        qr.amount ? `Số tiền: ${formatCurrency(qr.amount)}` : null,
        qr.message ? `Nội dung: ${qr.message}` : null,
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  // Chia se: uu tien gui kem anh QR; trinh duyet khong ho tro thi chi gui chu; khong co Web Share thi sao chep
  const share = async () => {
    if (!qr) return;
    try {
      const file = dataUrlToFile(qr.dataUrl, fileName);
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title, text: summary });
        return;
      }
      if (navigator.share) {
        await navigator.share({ title, text: summary });
        return;
      }
      await navigator.clipboard?.writeText(summary);
      toast.success("Đã sao chép thông tin chuyển khoản");
    } catch (err) {
      // AbortError = nguoi dung tu dong bang chia se, khong phai loi
      if ((err as Error)?.name !== "AbortError") toast.error("Không chia sẻ được — hãy tải ảnh xuống");
    }
  };

  return (
    <Dialog open={!!qr} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Quét bằng ứng dụng ngân hàng bất kỳ — số tiền và nội dung đã điền sẵn.</DialogDescription>
        </DialogHeader>
        {qr && (
          <div className="space-y-3 text-center">
            <img src={qr.dataUrl} alt={`Mã VietQR chuyển khoản tới ${qr.account.bankName} ${qr.account.accountNumber}`} className="mx-auto w-64 rounded-lg bg-white p-2" />
            <div className="space-y-0.5 text-sm">
              {qr.amount ? <p className="text-xl font-bold">{formatCurrency(qr.amount)}</p> : null}
              <p className="font-medium">{qr.account.bankName}</p>
              <p className="font-mono">{qr.account.accountNumber}</p>
              {qr.account.accountName && <p className="text-muted-foreground">{qr.account.accountName}</p>}
              {qr.message && <p className="text-muted-foreground">Nội dung: {qr.message}</p>}
              {/* Co ma doi chieu: khi tien ve qua ket noi ngan hang, app tu gach no theo noi dung chuyen khoan */}
              {qr.paymentCode && (
                <p className="text-xs text-muted-foreground">Giữ nguyên nội dung để ứng dụng tự gạch nợ khi tiền về (cần kết nối ngân hàng).</p>
              )}
            </div>
            <div className="flex justify-center gap-2">
              <Button asChild variant="outline" size="sm">
                <a href={qr.dataUrl} download={fileName}>
                  <Download className="size-4" /> Tải ảnh
                </a>
              </Button>
              <Button variant="outline" size="sm" onClick={share}>
                <Share2 className="size-4" /> Chia sẻ
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigator.clipboard?.writeText(summary).then(() => toast.success("Đã sao chép"))}
                aria-label="Sao chép thông tin chuyển khoản"
              >
                <Copy className="size-4" />
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
