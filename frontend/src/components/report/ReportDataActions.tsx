import { useRef, useState } from "react";
import { DatabaseBackup, FileDown, FileSpreadsheet, FileText, FileUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { downloadBlob, reportService } from "@/services/reportService";
import { toastError } from "@/lib/notify";
import { toISODate } from "@/lib/utils";

export type ImportErrorItem = { line: number; reason: string };
type Busy = "excel" | "csv" | "pdf" | "backup" | "restore" | "csv-import" | null;

interface Props {
  range: { from: string; to: string };
  /** Du lieu vua doi (import / restore) -> trang tai lai bao cao */
  onDataChanged: () => void;
  /** Cac dong CSV loi cua lan import gan nhat */
  onImportErrors: (errors: ImportErrorItem[]) => void;
}

/** Xuat Excel / CSV / PDF theo khoang ngay, nhap CSV, sao luu / khoi phuc JSON */
export function ReportDataActions({ range, onDataChanged, onImportErrors }: Props) {
  const [exporting, setExporting] = useState<Busy>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  const handleExport = async (kind: "excel" | "csv" | "pdf") => {
    setExporting(kind);
    try {
      const fn = kind === "excel" ? reportService.exportExcel : kind === "csv" ? reportService.exportCsv : reportService.exportPdf;
      const ext = kind === "excel" ? "xlsx" : kind;
      const res = await fn(range.from, range.to);
      downloadBlob(new Blob([res.data]), `bao-cao-${range.from}_${range.to}.${ext}`);
    } catch (err) {
      toastError(err);
    } finally {
      setExporting(null);
    }
  };

  const handleBackup = async () => {
    setExporting("backup");
    try {
      const res = await reportService.exportBackupJson();
      downloadBlob(new Blob([res.data], { type: "application/json" }), `money-manager-backup-${toISODate(new Date())}.json`);
    } catch (err) {
      toastError(err);
    } finally {
      setExporting(null);
    }
  };

  const handleRestoreFile = async (file?: File) => {
    if (!file) return;
    if (!window.confirm("Restore sẽ nhập thêm dữ liệu từ file backup vào tài khoản hiện tại. Tiếp tục?")) {
      if (restoreInputRef.current) restoreInputRef.current.value = "";
      return;
    }
    setExporting("restore");
    try {
      const result = await reportService.restoreBackupJson(file);
      toast.success(`Đã restore: ${result.wallets || 0} ví, ${result.categories || 0} danh mục, ${result.transactions || 0} giao dịch`);
      onDataChanged();
    } catch (err) {
      toastError(err);
    } finally {
      setExporting(null);
      if (restoreInputRef.current) restoreInputRef.current.value = "";
    }
  };

  const handleCsvFile = async (file?: File) => {
    if (!file) return;
    setExporting("csv-import");
    try {
      const result = await reportService.importTransactionsCsv(file);
      onImportErrors(result.errors || []);
      toast.success(
        `Đã import ${result.imported} giao dịch` +
          (result.skipped ? `, bỏ qua ${result.skipped} dòng trùng` : "") +
          (result.failed ? `, ${result.failed} dòng lỗi` : "")
      );
      onDataChanged();
    } catch (err) {
      toastError(err);
    } finally {
      setExporting(null);
      if (csvInputRef.current) csvInputRef.current.value = "";
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => handleExport("excel")} loading={exporting === "excel"}>
        <FileSpreadsheet className="size-4" /> Excel
      </Button>
      <Button variant="outline" onClick={() => handleExport("csv")} loading={exporting === "csv"}>
        <FileDown className="size-4" /> CSV
      </Button>
      <Button variant="outline" onClick={() => csvInputRef.current?.click()} loading={exporting === "csv-import"}>
        <FileUp className="size-4" /> Import CSV
      </Button>
      <Button variant="outline" onClick={() => handleExport("pdf")} loading={exporting === "pdf"}>
        <FileText className="size-4" /> PDF
      </Button>
      <Button variant="outline" onClick={handleBackup} loading={exporting === "backup"}>
        <DatabaseBackup className="size-4" /> Backup
      </Button>
      <Button variant="outline" onClick={() => restoreInputRef.current?.click()} loading={exporting === "restore"}>
        <FileUp className="size-4" /> Restore
      </Button>
      <input
        ref={csvInputRef}
        type="file"
        accept="text/csv,.csv"
        className="hidden"
        aria-label="Chọn file CSV để import"
        onChange={(event) => void handleCsvFile(event.target.files?.[0])}
      />
      <input
        ref={restoreInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        aria-label="Chọn file backup để khôi phục"
        onChange={(event) => void handleRestoreFile(event.target.files?.[0])}
      />
    </div>
  );
}
