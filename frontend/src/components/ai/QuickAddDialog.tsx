/** Hop thoai ghi nhanh (mo tu nut micro tren Header, hoac duong dan /?quickAdd=voice tu phim tat app). */

import { useEffect, useRef, useState } from "react";
import { Camera, Keyboard, Mic, MicOff } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ActionCard } from "@/components/ai/AiChatParts";
import { TransactionFormDialog } from "@/components/transaction/TransactionFormDialog";
import { aiService, type AiAction, type TransactionDraft } from "@/services/aiService";
import { cn } from "@/lib/utils";
import type { Transaction } from "@/types";
import { toastError } from "@/lib/notify";

// Web Speech API (Chrome/Edge/Safari) - chua co trong lib.dom cua TypeScript
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechCtor = new () => SpeechRecognitionLike;
/** Lop nhan giong noi cua trinh duyet (Chrome / Safari dung ten co tien to webkit); null = khong ho tro (vd Firefox) */
const getSpeechCtor = (): SpeechCtor | null => {
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
};

/** Cach nhap: noi / go / anh hoa don */
type Mode = "voice" | "text" | "receipt";

/**
 * Ghi nhanh: noi ("an trua 45 nghin tien mat"), go nhanh, hoac chup hoa don ->
 * AI soan giao dich -> nguoi dung Xac nhan / Sua / Huy. Khong ghi gi khi chua xac nhan.
 */
export function QuickAddDialog({ open, onClose, initialMode = "voice" }: { open: boolean; onClose: () => void; initialMode?: Mode }) {
  const speechSupported = typeof window !== "undefined" && !!getSpeechCtor();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<AiAction | null>(null);
  const [draft, setDraft] = useState<TransactionDraft | null>(null);
  const [editing, setEditing] = useState<Partial<Transaction> | null>(null);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Moi lan mo: ve trang thai ban dau; trinh duyet khong nghe duoc thi chuyen sang go
  useEffect(() => {
    if (!open) return;
    setMode(initialMode === "voice" && !speechSupported ? "text" : initialMode);
    setText("");
    setAction(null);
    setDraft(null);
  }, [open, initialMode, speechSupported]);

  // Go component thi tat micro
  useEffect(() => () => recognition.current?.stop(), []);

  // Gui cau mo ta cho AI soan giao dich (chua ghi gi vao so)
  const submitText = async (value: string) => {
    if (value.trim().length < 2) return;
    setBusy(true);
    try {
      const result = await aiService.draftText(value.trim());
      setAction(result.action);
      setDraft(result.draft);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  // Bat dau nghe (tieng Viet); noi xong (onend) thi tu gui doan da nghe duoc cho AI
  const startListening = () => {
    const Ctor = getSpeechCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = "vi-VN";
    // Hien chu ngay trong luc dang noi; continuous = false: dung lai khi nguoi dung ngung noi
    rec.interimResults = true;
    rec.continuous = false;
    let finalText = "";
    rec.onresult = (event) => {
      const parts = Array.from(event.results);
      finalText = parts.map((r) => r[0].transcript).join(" ");
      setText(finalText);
    };
    rec.onerror = (event) => {
      setListening(false);
      if (event.error === "not-allowed") toast.error("Hãy cho phép dùng micro để nhập bằng giọng nói");
      else if (event.error !== "aborted" && event.error !== "no-speech") toast.error("Không nhận được giọng nói, thử lại hoặc gõ tay");
    };
    rec.onend = () => {
      setListening(false);
      if (finalText.trim()) void submitText(finalText);
    };
    recognition.current = rec;
    setText("");
    setListening(true);
    rec.start();
  };

  // Gui anh hoa don cho AI doc. Xoa gia tri o chon file de chon lai cung 1 anh van kich hoat onChange
  const onReceipt = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const result = await aiService.draftReceipt(file);
      setAction(result.action);
      setDraft(result.draft);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  // Xac nhan de xuat -> luc nay backend moi tao giao dich; dong hop thoai sau 0,6 giay
  const confirm = async (id: number) => {
    const done = await aiService.confirmAction(id);
    setAction(done);
    toast.success("Đã ghi giao dịch");
    setTimeout(onClose, 600);
  };

  // Huy de xuat (khong ghi gi)
  const cancel = async (id: number) => {
    setAction(await aiService.cancelAction(id));
  };

  /** Sua tay: huy de xuat roi mo form da dien san */
  const editManually = async () => {
    if (!draft || !action) return;
    await aiService.cancelAction(action.id).catch(() => undefined);
    setEditing({
      type: draft.type,
      amount: draft.amount,
      walletId: draft.walletId,
      categoryId: draft.categoryId,
      description: draft.description,
      note: draft.note || null,
      transactionDate: draft.transactionDate,
      receiptUrl: draft.receiptUrl || null,
    } as Partial<Transaction>);
  };

  return (
    <>
      <Dialog open={open && !editing} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Ghi nhanh</DialogTitle>
            <DialogDescription>Nói hoặc gõ một câu, hoặc chụp hóa đơn — AI soạn giao dịch để bạn xác nhận.</DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ["voice", Mic, "Nói", !speechSupported],
                ["text", Keyboard, "Gõ", false],
                ["receipt", Camera, "Hóa đơn", false],
              ] as const
            ).map(([value, Icon, label, disabled]) => (
              <button
                key={value}
                type="button"
                disabled={disabled}
                onClick={() => setMode(value)}
                title={disabled ? "Trình duyệt chưa hỗ trợ nhận giọng nói" : undefined}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-lg border p-2 text-xs disabled:opacity-40",
                  mode === value ? "border-primary bg-primary/5 text-primary" : "hover:bg-muted"
                )}
              >
                <Icon className="size-5" />
                {label}
              </button>
            ))}
          </div>

          {!action && mode === "voice" && (
            <div className="flex flex-col items-center gap-3 py-2">
              <button
                type="button"
                onClick={listening ? () => recognition.current?.stop() : startListening}
                disabled={busy}
                aria-label={listening ? "Dừng nghe" : "Bắt đầu nói"}
                className={cn(
                  "flex size-20 items-center justify-center rounded-full text-white shadow-lg transition",
                  listening ? "animate-pulse bg-red-500" : "bg-primary hover:scale-105"
                )}
              >
                {listening ? <MicOff className="size-8" /> : <Mic className="size-8" />}
              </button>
              <p className="min-h-5 text-center text-sm text-muted-foreground">
                {busy ? "AI đang soạn giao dịch..." : text || (listening ? "Đang nghe..." : "Ví dụ: “ăn trưa 45 nghìn tiền mặt”")}
              </p>
            </div>
          )}

          {!action && mode === "text" && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void submitText(text);
              }}
            >
              <Input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="VD: đổ xăng 80k hôm qua" maxLength={500} />
              <Button type="submit" loading={busy} disabled={text.trim().length < 2}>
                Soạn
              </Button>
            </form>
          )}
          {!action && mode === "text" && !speechSupported && (
            <p className="text-xs text-muted-foreground">Mẹo: bấm nút micro trên bàn phím điện thoại để nói thay vì gõ.</p>
          )}

          {!action && mode === "receipt" && (
            <div className="space-y-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => onReceipt(e.target.files?.[0])}
              />
              <Button className="w-full" onClick={() => fileRef.current?.click()} loading={busy}>
                <Camera className="size-4" /> Chụp / chọn ảnh hóa đơn
              </Button>
              <p className="text-xs text-muted-foreground">Ảnh được lưu kèm giao dịch sau khi bạn xác nhận.</p>
            </div>
          )}

          {action && (
            <div className="space-y-2">
              <ActionCard action={action} onConfirm={confirm} onCancel={cancel} />
              {action.status === "pending" && (
                <Button variant="ghost" size="sm" className="w-full" onClick={editManually}>
                  Sửa chi tiết trước khi lưu
                </Button>
              )}
              {action.status !== "pending" && (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    setAction(null);
                    setDraft(null);
                    setText("");
                  }}
                >
                  Ghi khoản khác
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      {/* Form giao dich day du, dien san tu ban nhap cua AI (thay cho hop thoai ghi nhanh) */}
      {editing && (
        <TransactionFormDialog
          open={!!editing}
          onClose={() => {
            setEditing(null);
            onClose();
          }}
          transaction={null}
          prefill={editing}
          onSaved={() => undefined}
        />
      )}
    </>
  );
}
