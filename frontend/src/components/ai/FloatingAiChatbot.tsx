/**
 * Nut chat AI noi o goc man hinh (moi trang tru /ai): keo tha duoc, bam de mo khung chat nho.
 * Logic chat (stream, xac nhan de xuat, lich su, gioi han luot) nam trong hook useAiChat; file nay chi lo giao dien.
 */

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Bot, Clock, History, MessageCircle, Send, Sparkles, Square, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { aiService, type AiChatSession, type AiMode } from "@/services/aiService";
import { AI_PRESETS, useAiChat, type AiChatUiMessage } from "@/hooks/useAiChat";
import { AssistantMessageBody, CopyButton } from "@/components/ai/AiChatParts";

/** Loi chao hien san (chi o phia trinh duyet, khong gui len server) */
const WELCOME_MESSAGE: AiChatUiMessage = {
  id: "welcome",
  role: "assistant",
  content:
    "Mình là trợ lý tài chính AI. Mình tự **tra cứu dữ liệu thật** của bạn để trả lời, và có thể **ghi giao dịch** từ câu nói như _\"ăn trưa 45k\"_ — bạn chỉ cần bấm Xác nhận.\n\nHỏi mình bất cứ điều gì!",
  mode: "advisor",
  timestamp: new Date(),
};

/** Cac che do tro ly, nhan ngan cho khung chat nho */
const MODES: Array<{ id: AiMode; label: string }> = [
  { id: "advisor", label: "Cố vấn" },
  { id: "forecast", label: "Dự báo" },
  { id: "risk", label: "Rủi ro" },
  { id: "budget", label: "Kế hoạch" },
  { id: "transaction_parser", label: "Ghi GD" },
];

// Kich thuoc nut tron (px) va khoang cach toi thieu toi mep man hinh khi keo
const BUBBLE_SIZE = 56;
const BUBBLE_PADDING = 8;

/**
 * 1 tin nhan: cua nguoi dung (chu thuong) hoac cua AI (markdown + the xac nhan).
 * memo: dang stream tin moi thi cac tin cu khong ve lai
 */
const MessageBubble = memo(function MessageBubble({
  message,
  onConfirm,
  onCancel,
}: {
  message: AiChatUiMessage;
  onConfirm: (id: number) => Promise<void>;
  onCancel: (id: number) => Promise<void>;
}) {
  if (message.role === "user") {
    return (
      <div className="ml-auto max-w-[88%] rounded-lg border bg-primary px-3 py-2 text-primary-foreground">
        <p className="break-words text-sm leading-6">{message.content}</p>
      </div>
    );
  }
  return (
    <div className={cn("max-w-[92%] rounded-lg border bg-muted/40 px-3 py-2", message.error && "border-destructive/30")}>
      <AssistantMessageBody message={message} compact onConfirm={onConfirm} onCancel={onCancel} />
      {!message.streaming && message.content && message.id !== "welcome" && (
        <div className="mt-1 flex items-center gap-2">
          <CopyButton text={message.content} />
          {message.model && <span className="text-[10px] text-muted-foreground/40">{message.model}</span>}
        </div>
      )}
    </div>
  );
});

/** Nut + bang 15 cuoc tro chuyen gan nhat: bam 1 dong de mo lai, nut thung rac de xoa */
function SessionHistory({ onLoad }: { onLoad: (sessionId: number) => void }) {
  const [open, setOpen] = useState(false);
  const [sessions, setSessions] = useState<AiChatSession[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await aiService.listSessions(1, 15);
      setSessions(data.items);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  // Moi lan mo bang thi tai lai danh sach
  const toggle = useCallback(() => {
    setOpen((v) => {
      if (!v) load();
      return !v;
    });
  }, [load]);

  const handleDelete = useCallback(async (e: React.MouseEvent, id: number) => {
    // Khong de cu bam lan len dong cha (se mo lai cuoc tro chuyen vua xoa)
    e.stopPropagation();
    try {
      await aiService.deleteSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      toast.success("Đã xóa phiên chat");
    } catch {
      toast.error("Xóa thất bại");
    }
  }, []);

  return (
    <div className="relative">
      <Button variant="ghost" size="icon-sm" onClick={toggle} title="Lịch sử hội thoại">
        <History className="size-4" />
      </Button>
      {open && (
        <div className="absolute right-0 top-8 z-10 w-64 rounded-lg border bg-background shadow-lg">
          <div className="flex items-center justify-between border-b px-3 py-2">
            <span className="text-xs font-medium text-muted-foreground">Phiên chat gần đây</span>
            <button type="button" onClick={() => setOpen(false)}>
              <X className="size-3.5 text-muted-foreground" />
            </button>
          </div>
          <div className="max-h-60 overflow-y-auto py-1">
            {loading && <p className="px-3 py-2 text-xs text-muted-foreground">Đang tải...</p>}
            {!loading && sessions.length === 0 && <p className="px-3 py-2 text-xs text-muted-foreground">Chưa có phiên nào</p>}
            {sessions.map((s) => (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  onLoad(s.id);
                  setOpen(false);
                }}
                onKeyDown={(e) => e.key === "Enter" && (onLoad(s.id), setOpen(false))}
                className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left hover:bg-muted/60"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{s.title || "Không tiêu đề"}</p>
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="size-2.5" />
                    {new Date(s.updatedAt).toLocaleDateString("vi-VN")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleDelete(e, s.id)}
                  className="shrink-0 rounded p-0.5 text-muted-foreground/60 hover:bg-destructive/10 hover:text-destructive"
                  title="Xóa phiên"
                >
                  <Trash2 className="size-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function FloatingAiChatbot() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [bubblePos, setBubblePos] = useState<{ top: number; left: number } | null>(null);
  const chat = useAiChat({ welcome: WELCOME_MESSAGE, maxMessages: 60 });
  const { messages, mode, setMode, loading, status, send, stop, confirmAction, cancelAction, reset, loadSession } = chat;

  // Vi tri nut chat: ref de doc trong luc keo (khong cho re-render), state de ve lai
  const bubblePosRef = useRef({ top: 0, left: 0 });
  // Diem bat dau keo; moved = da keo qua 5px (khi do tha tay khong tinh la bam mo chat)
  const dragRef = useRef({ startPX: 0, startPY: 0, startTop: 0, startLeft: 0, moved: false });
  const listRef = useRef<HTMLDivElement>(null);

  // Vi tri ban dau: goc phai duoi; man hinh nho chua cho thanh menu duoi
  useEffect(() => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const top = H - (W >= 1024 ? 24 : 80) - BUBBLE_SIZE;
    const left = W - (W >= 1024 ? 24 : 16) - BUBBLE_SIZE;
    bubblePosRef.current = { top, left };
    setBubblePos({ top, left });
  }, []);

  // Co tin moi / dang stream -> cuon xuong cuoi danh sach
  useEffect(() => {
    if (!open) return;
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, open]);

  // Keo tha bang Pointer Events (chuot + cam ung); setPointerCapture: van nhan su kien khi con tro ra ngoai nut
  const handleBubblePointerDown = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startPX: e.clientX,
      startPY: e.clientY,
      startTop: bubblePosRef.current.top,
      startLeft: bubblePosRef.current.left,
      moved: false,
    };
  }, []);

  const handleBubblePointerMove = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    const dx = e.clientX - dragRef.current.startPX;
    const dy = e.clientY - dragRef.current.startPY;
    if (!dragRef.current.moved && (Math.abs(dx) > 5 || Math.abs(dy) > 5)) dragRef.current.moved = true;
    if (!dragRef.current.moved) return;
    // Giu nut nam trong man hinh
    const newTop = Math.max(BUBBLE_PADDING, Math.min(window.innerHeight - BUBBLE_SIZE - BUBBLE_PADDING, dragRef.current.startTop + dy));
    const newLeft = Math.max(BUBBLE_PADDING, Math.min(window.innerWidth - BUBBLE_SIZE - BUBBLE_PADDING, dragRef.current.startLeft + dx));
    bubblePosRef.current = { top: newTop, left: newLeft };
    setBubblePos({ top: newTop, left: newLeft });
  }, []);

  // Tha tay ma chua keo -> coi la bam: mo khung chat
  const handleBubblePointerUp = useCallback(() => {
    if (!dragRef.current.moved) setOpen(true);
  }, []);

  // Gui cau hoi (o nhap hoac goi y co san) theo che do dang chon; dang tra loi thi bo qua
  const submit = useCallback(
    (text = input, selectedMode: AiMode = mode) => {
      if (!text.trim() || loading) return;
      setInput("");
      send(text, selectedMode);
    },
    [input, mode, loading, send]
  );

  // May chu chua cau hinh AI -> khoa o nhap
  const disabled = status ? !status.enabled : false;

  return (
    <>
      {!open && bubblePos && (
        <button
          type="button"
          onPointerDown={handleBubblePointerDown}
          onPointerMove={handleBubblePointerMove}
          onPointerUp={handleBubblePointerUp}
          aria-label="Mở AI tài chính"
          style={{ top: bubblePos.top, left: bubblePos.left }}
          className="fixed z-50 flex size-14 cursor-grab touch-none select-none items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl ring-4 ring-primary/20 transition-shadow hover:shadow-2xl active:cursor-grabbing"
        >
          <MessageCircle className="size-6" />
        </button>
      )}

      {open && (
        <div className="fixed bottom-20 right-4 z-50 lg:bottom-6 lg:right-6">
          <section className="flex h-[min(720px,calc(100dvh-9rem))] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-lg border bg-background shadow-2xl sm:w-[440px] lg:h-[min(720px,calc(100dvh-4rem))]">
            <header className="flex items-center justify-between border-b px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <Bot className="size-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">Trợ lý tài chính AI</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {status
                      ? status.enabled
                        ? `${status.model} · còn ${Math.max(0, status.dailyLimit - status.usedToday)} lượt hôm nay`
                        : "Chưa cấu hình AI"
                      : "Đang kết nối..."}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <SessionHistory onLoad={loadSession} />
                <Button variant="ghost" size="icon-sm" onClick={reset} title="Hội thoại mới">
                  <Trash2 className="size-4" />
                </Button>
                <Button variant="ghost" size="icon-sm" onClick={() => setOpen(false)} title="Đóng">
                  <X className="size-4" />
                </Button>
              </div>
            </header>

            <div className="border-b px-3 py-2">
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {MODES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMode(item.id)}
                    className={cn(
                      "inline-flex shrink-0 items-center rounded-md border px-2.5 py-1.5 text-xs font-medium transition",
                      mode === item.id ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted"
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto p-3">
              {disabled && (
                <p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-xs">
                  AI chưa được cấu hình trên server. Đặt <code>GEMINI_API_KEY</code> (hoặc <code>AI_PROVIDER=openai</code> +{" "}
                  <code>OPENAI_BASE_URL</code>) trong <code>backend/.env</code>.
                </p>
              )}
              {messages.map((message) => (
                <MessageBubble key={message.id} message={message} onConfirm={confirmAction} onCancel={cancelAction} />
              ))}
            </div>

            <div className="border-t px-3 pt-2.5">
              {/* Goi y cau hoi nhanh khi chua co tin nao (chi co loi chao) */}
              {messages.length <= 1 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {AI_PRESETS.slice(0, 5).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={loading || disabled}
                      onClick={() => submit(p.prompt, p.mode)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2.5 py-1.5 text-xs font-medium hover:bg-muted/80 disabled:opacity-50"
                    >
                      <Sparkles className="size-3.5" />
                      {p.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-end gap-2 pb-3">
                <Textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  rows={2}
                  disabled={disabled}
                  placeholder="Hỏi 'tháng này ăn uống hết bao nhiêu?' hoặc nhập 'cà phê 35k'..."
                  className="max-h-32 min-h-[52px] resize-none"
                  onKeyDown={(e) => {
                    // Enter = gui, Shift+Enter = xuong dong
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
                {loading ? (
                  <Button size="icon" variant="outline" onClick={stop} aria-label="Dừng">
                    <Square className="size-4" />
                  </Button>
                ) : (
                  <Button size="icon" onClick={() => submit()} disabled={!input.trim() || disabled} aria-label="Gửi">
                    <Send className="size-4" />
                  </Button>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
