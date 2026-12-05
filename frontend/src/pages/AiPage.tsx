/**
 * Trang Tro ly AI (/ai), ban day du cua nut chat noi: cot trai la 30 cuoc tro chuyen gan nhat (mo lai / xoa),
 * ben phai la khung chat (cau hoi goi y, chon che do, de xuat thao tac can xac nhan). Logic chat nam trong hook useAiChat.
 */

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Bot, Brain, ChartNoAxesCombined, Clock, PiggyBank, Plus, Send, ShieldAlert, Sparkles, Square, Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { aiService, type AiChatSession, type AiMode } from "@/services/aiService";
import { AI_PRESETS, useAiChat, type AiChatUiMessage } from "@/hooks/useAiChat";
import { AssistantMessageBody, CopyButton } from "@/components/ai/AiChatParts";

/** Loi chao hien san (chi o trinh duyet, khong luu len server) */
const WELCOME_MESSAGE: AiChatUiMessage = {
  id: "welcome",
  role: "assistant",
  content:
    "Xin chào! Mình là **trợ lý tài chính AI** của bạn.\n\nMình tự tra cứu dữ liệu thật trong ứng dụng để trả lời, ví dụ:\n- 📊 *\"Tháng này mình chi ăn uống bao nhiêu, so với tháng trước?\"*\n- 🔮 *\"Cuối tháng mình còn bao nhiêu tiền?\"*\n- ⚠️ *\"Có khoản chi nào bất thường không?\"*\n- 🧾 *\"Cà phê 35k ví tiền mặt\"* → mình soạn sẵn giao dịch, bạn bấm **Xác nhận** là xong.\n\nChọn một phân tích nhanh bên dưới hoặc hỏi bất kỳ điều gì!",
  mode: "advisor",
  timestamp: new Date(),
};

/** Cac che do tro ly kem icon (thanh chon duoi khung chat) */
const QUICK_MODES: Array<{ id: AiMode; label: string; icon: typeof Brain }> = [
  { id: "advisor", label: "Cố vấn", icon: Brain },
  { id: "forecast", label: "Dự báo", icon: ChartNoAxesCombined },
  { id: "risk", label: "Rủi ro", icon: ShieldAlert },
  { id: "budget", label: "Kế hoạch", icon: PiggyBank },
  { id: "transaction_parser", label: "Ghi giao dịch", icon: Wand2 },
];

/**
 * 1 tin nhan: cua nguoi dung hoac cua AI (markdown, cac buoc tra cuu, the xac nhan) + gio gui.
 * memo: tin cu khong ve lai khi tin moi dang stream
 */
const MessageBubble = memo(function MessageBubble({
  msg,
  onConfirm,
  onCancel,
}: {
  msg: AiChatUiMessage;
  onConfirm: (id: number) => Promise<void>;
  onCancel: (id: number) => Promise<void>;
}) {
  const time = msg.timestamp.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  if (msg.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-tr-sm bg-primary px-4 py-3 text-primary-foreground">
          <p className="break-words text-sm leading-relaxed">{msg.content}</p>
          <p className="mt-1 text-right text-[10px] opacity-60">{time}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="flex gap-3">
      <div className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Bot className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className={cn("rounded-2xl rounded-tl-sm border bg-muted/30 px-4 py-3", msg.error && "border-destructive/30")}>
          <AssistantMessageBody message={msg} onConfirm={onConfirm} onCancel={onCancel} />
        </div>
        {!msg.streaming && msg.id !== "welcome" && (
          <div className="mt-1 flex items-center gap-2">
            {msg.content && <CopyButton text={msg.content} />}
            {msg.model && <span className="text-[10px] text-muted-foreground/40">{msg.model}</span>}
            <span className="text-[10px] text-muted-foreground/40">{time}</span>
          </div>
        )}
      </div>
    </div>
  );
});

export default function AiPage() {
  const [input, setInput] = useState("");
  const [sessions, setSessions] = useState<AiChatSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  // Danh sach cuoc tro chuyen (loi thi giu danh sach cu, khong bao)
  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      const data = await aiService.listSessions(1, 30);
      setSessions(data.items);
    } catch {
      /* ignore */
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  const { messages, mode, setMode, sessionId, loading, status, send, stop, confirmAction, cancelAction, reset, loadSession } =
    // onSessionChanged: tao cuoc tro chuyen moi / doi tieu de -> tai lai cot lich su
    useAiChat({ welcome: WELCOME_MESSAGE, onSessionChanged: loadSessions });

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  // Co tin moi / dang stream -> cuon xuong cuoi
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  // Gui cau hoi (o nhap hoac goi y) theo che do dang chon; dang tra loi thi bo qua
  const submit = useCallback(
    (text = input, selectedMode: AiMode = mode) => {
      if (!text.trim() || loading) return;
      setInput("");
      send(text, selectedMode);
    },
    [input, mode, loading, send]
  );

  const deleteSession = useCallback(
    async (e: React.MouseEvent, id: number) => {
      e.stopPropagation();
      try {
        await aiService.deleteSession(id);
        setSessions((prev) => prev.filter((s) => s.id !== id));
        // Xoa dung cuoc tro chuyen dang mo -> ve khung chat moi
        if (sessionId === id) reset();
        toast.success("Đã xóa phiên chat");
      } catch {
        toast.error("Xóa thất bại");
      }
    },
    [sessionId, reset]
  );

  // May chu chua cau hinh AI -> khoa o nhap
  const disabled = status ? !status.enabled : false;

  return (
    <div className="flex h-[calc(100dvh-5rem)] gap-4 lg:h-[calc(100dvh-2rem)]">
      <aside className="hidden w-56 shrink-0 flex-col gap-2 lg:flex">
        <Button variant="outline" size="sm" onClick={reset} className="w-full gap-2">
          <Plus className="size-4" />
          Hội thoại mới
        </Button>
        <div className="flex-1 overflow-y-auto rounded-lg border bg-muted/20 p-1">
          <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">Lịch sử</p>
          {sessionsLoading && sessions.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">Đang tải...</p>}
          {!sessionsLoading && sessions.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">Chưa có phiên nào</p>}
          {sessions.map((s) => (
            <div
              key={s.id}
              role="button"
              tabIndex={0}
              onClick={() => loadSession(s.id)}
              onKeyDown={(e) => e.key === "Enter" && loadSession(s.id)}
              className={cn(
                "flex w-full cursor-pointer items-center justify-between gap-1.5 rounded-md px-2 py-2 text-left transition hover:bg-muted/60",
                sessionId === s.id && "bg-primary/10 text-primary"
              )}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium leading-snug">{s.title || "Không tiêu đề"}</p>
                <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  <Clock className="size-2.5" />
                  {new Date(s.updatedAt).toLocaleDateString("vi-VN")}
                </p>
              </div>
              <button
                type="button"
                onClick={(e) => deleteSession(e, s.id)}
                className="shrink-0 rounded p-0.5 text-muted-foreground/40 hover:bg-destructive/10 hover:text-destructive"
                title="Xóa phiên"
              >
                <Trash2 className="size-3" />
              </button>
            </div>
          ))}
        </div>
        {status?.enabled && (
          <p className="px-1 text-[10px] text-muted-foreground">
            {status.model} · đã dùng {status.usedToday}/{status.dailyLimit} lượt hôm nay
          </p>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {disabled && (
          <p className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
            AI chưa được cấu hình trên server. Đặt <code>GEMINI_API_KEY</code> (hoặc <code>AI_PROVIDER=openai</code> cùng{" "}
            <code>OPENAI_BASE_URL</code>, <code>OPENAI_MODEL</code>) trong <code>backend/.env</code> rồi khởi động lại.
          </p>
        )}

        {messages.length <= 1 && (
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {AI_PRESETS.map((card) => (
              <button
                key={card.id}
                type="button"
                disabled={loading || disabled}
                onClick={() => submit(card.prompt, card.mode)}
                className="flex items-start gap-3 rounded-xl border bg-card p-3 text-left transition hover:bg-muted/60 hover:shadow-sm disabled:opacity-50"
              >
                <card.icon className={cn("mt-0.5 size-5 shrink-0", card.color)} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{card.label}</p>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{card.desc}</p>
                </div>
              </button>
            ))}
          </div>
        )}

        <div ref={listRef} className={cn("flex-1 space-y-4 overflow-y-auto pr-1", messages.length > 1 && "mb-4")}>
          {messages.map((msg) => (
            <MessageBubble key={msg.id} msg={msg} onConfirm={confirmAction} onCancel={cancelAction} />
          ))}
        </div>

        <div className="rounded-xl border bg-card p-3 shadow-sm">
          <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
            {QUICK_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition",
                  mode === m.id ? "border-primary bg-primary/10 text-primary" : "border-transparent hover:bg-muted"
                )}
              >
                <m.icon className="size-3.5" />
                {m.label}
              </button>
            ))}
          </div>

          {messages.length > 1 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {AI_PRESETS.slice(0, 4).map((card) => (
                <button
                  key={card.id}
                  type="button"
                  disabled={loading || disabled}
                  onClick={() => submit(card.prompt, card.mode)}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted/80 disabled:opacity-50"
                >
                  <Sparkles className="size-3" />
                  {card.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              rows={2}
              disabled={disabled}
              placeholder="Hỏi về tài chính, hoặc nhập giao dịch như 'ăn trưa 45k hôm nay'..."
              className="max-h-40 min-h-13 resize-none border-0 bg-transparent p-0 shadow-none focus-visible:ring-0"
              onKeyDown={(e) => {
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
      </div>
    </div>
  );
}
