/**
 * Muc "Bao cao tai chinh qua email" trong the Cai dat thong bao: chon tan suat (luu qua onChange cua the cha),
 * xem truoc email ky gan nhat, gui thu toi email cua minh.
 */

import { useState } from "react";
import { Eye, Mail, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { reportService, type ReportEmailPeriod, type ReportEmailPreview } from "@/services/reportService";
import type { ReportEmailFrequency } from "@/types";
import { toastError } from "@/lib/notify";

const FREQUENCY_LABELS: Record<ReportEmailFrequency, string> = {
  off: "Tắt",
  weekly: "Hằng tuần (sáng thứ Hai)",
  monthly: "Hằng tháng (ngày 1)",
  both: "Cả tuần và tháng",
};

interface Props {
  value: ReportEmailFrequency;
  disabled?: boolean;
  onChange: (value: ReportEmailFrequency) => void;
}

/** Bat/tat bao cao tai chinh dinh ky qua email + xem truoc + gui thu */
export function ReportEmailSettings({ value, disabled, onChange }: Props) {
  const [preview, setPreview] = useState<ReportEmailPreview | null>(null);
  const [loading, setLoading] = useState<"preview" | "send" | null>(null);
  // Xem truoc / gui thu: bao cao thang neu chi bat hang thang, con lai la bao cao tuan
  const period: ReportEmailPeriod = value === "monthly" ? "monthly" : "weekly";

  const openPreview = async () => {
    setLoading("preview");
    try {
      setPreview(await reportService.emailPreview(period));
    } catch (err) {
      toastError(err, "Không tạo được bản xem trước");
    } finally {
      setLoading(null);
    }
  };

  const sendTest = async () => {
    setLoading("send");
    try {
      const result = await reportService.emailSendTest(period);
      toast.success(result.message);
    } catch (err) {
      toastError(err, "Không gửi được email thử");
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span>
          <span className="flex items-center gap-1.5 text-sm font-medium">
            <Mail className="size-4" /> Báo cáo tài chính qua email
          </span>
          <span className="text-xs text-muted-foreground">
            Tổng kết thu chi, biểu đồ và nhận xét do AI viết cho kỳ vừa qua. Kỳ không có giao dịch thì không gửi.
          </span>
        </span>
        <Select value={value} disabled={disabled} onValueChange={(v) => onChange(v as ReportEmailFrequency)}>
          <SelectTrigger aria-label="Tần suất báo cáo email" className="sm:w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(FREQUENCY_LABELS) as ReportEmailFrequency[]).map((key) => (
              <SelectItem key={key} value={key}>
                {FREQUENCY_LABELS[key]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={openPreview} loading={loading === "preview"} disabled={loading !== null}>
          <Eye /> Xem trước {period === "monthly" ? "báo cáo tháng" : "báo cáo tuần"}
        </Button>
        <Button variant="outline" size="sm" onClick={sendTest} loading={loading === "send"} disabled={loading !== null}>
          <Send /> Gửi thử tới email của tôi
        </Button>
      </div>

      <Dialog open={!!preview} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="max-h-[90vh] sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{preview?.subject}</DialogTitle>
            <DialogDescription className="flex items-center gap-1.5">
              {preview?.narrativeSource === "ai" ? (
                <>
                  <Sparkles className="size-3.5" /> Nhận xét do AI viết từ số liệu của bạn
                </>
              ) : (
                "Nhận xét tự động theo số liệu (AI chưa bật hoặc chưa trả lời)"
              )}
              {preview && !preview.hasActivity && " · Kỳ này không có giao dịch nên sẽ không được gửi tự động"}
            </DialogDescription>
          </DialogHeader>
          {preview && (
            <iframe
              title="Xem trước email báo cáo"
              // HTML email hien trong iframe sandbox rong: khong chay script, khong dieu huong, tach biet khoi app
              sandbox=""
              srcDoc={preview.html}
              className="h-[65vh] w-full rounded-md border bg-white"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
