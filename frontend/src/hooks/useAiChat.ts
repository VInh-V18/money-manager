/**
 * Hook quan ly khung chat voi tro ly AI: danh sach tin nhan, gui cau hoi va nhan tra loi dang stream (SSE),
 * hien buoc goi tool, the de xuat hanh dong (xac nhan / huy), dung giua chung, mo lai phien cu.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Brain,
  CalendarDays,
  ChartNoAxesCombined,
  PiggyBank,
  ShieldAlert,
  type LucideIcon,
} from "lucide-react";

import { getErrorMessage } from "@/lib/axios";
import {
  aiService,
  AiStreamError,
  type AiAction,
  type AiChatSessionDetail,
  type AiMode,
  type AiStatus,
  type AiStreamEvent,
} from "@/services/aiService";
import { toastError } from "@/lib/notify";

/** 1 buoc AI goi cong cu (hien "Dang tra cuu..." kem trang thai) */
export interface AiToolStep {
  id: string;
  name: string;
  label: string;
  status: "running" | "done" | "error";
  summary?: string;
}

/** 1 tin nhan tren giao dien (khac ban luu DB: co them trang thai stream, buoc tool, the hanh dong) */
export interface AiChatUiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode?: AiMode;
  model?: string;
  steps?: AiToolStep[];
  actions?: AiAction[];
  streaming?: boolean;
  error?: boolean;
  timestamp: Date;
}

/** Nut "phan tich nhanh" tren trang AI */
export interface AiPreset {
  id: string;
  label: string;
  desc: string;
  mode: AiMode;
  prompt: string;
  icon: LucideIcon;
  color: string;
}

/** Phan tich nhanh: gui prompt co san qua agent (agent tu goi tool phu hop) */
export const AI_PRESETS: AiPreset[] = [
  {
    id: "report",
    label: "Báo cáo tháng",
    desc: "Thu/chi, danh mục chính, ngân sách, nợ, mục tiêu",
    mode: "advisor",
    icon: Brain,
    color: "text-blue-500",
    prompt:
      "Tạo báo cáo tài chính tháng này: tóm tắt, thu/chi và tỉ lệ tiết kiệm, top danh mục chi, so với tháng trước, ngân sách, nợ & mục tiêu, rồi 3-5 hành động.",
  },
  {
    id: "anomaly",
    label: "Chi tiêu bất thường",
    desc: "Khoản lạ, danh mục tăng vọt, nhập trùng",
    mode: "risk",
    icon: AlertTriangle,
    color: "text-red-500",
    prompt: "Kiểm tra chi tiêu bất thường 30 ngày qua: khoản cao bất thường, danh mục tăng vọt, giao dịch nghi nhập trùng. Cái nào cần xử lý ngay?",
  },
  {
    id: "forecast",
    label: "Dự báo 30 ngày",
    desc: "Số dư dự kiến, điểm thấp nhất, khoản sắp đến hạn",
    mode: "forecast",
    icon: ChartNoAxesCombined,
    color: "text-purple-500",
    prompt: "Dự báo dòng tiền 30 ngày tới: số dư cuối kỳ, thời điểm thấp nhất, các khoản cố định và nợ sắp đến hạn. Tôi có nguy cơ thiếu tiền không?",
  },
  {
    id: "savings",
    label: "Gợi ý tiết kiệm",
    desc: "Khoản cắt giảm được ngay trong 7 ngày",
    mode: "budget",
    icon: PiggyBank,
    color: "text-green-500",
    prompt: "Dựa trên chi tiêu thực tế, gợi ý cách tiết kiệm cụ thể: danh mục nên cắt, mức chi mỗi ngày hợp lý và số tiền có thể tiết kiệm trong tháng này.",
  },
  {
    id: "weekly",
    label: "Tổng kết tuần",
    desc: "So với tuần trước + việc cần làm",
    mode: "advisor",
    icon: CalendarDays,
    color: "text-orange-500",
    prompt: "Tổng kết 7 ngày qua so với 7 ngày trước đó: tổng chi, top 3 danh mục, giao dịch đáng chú ý và 3 việc nên làm tuần tới.",
  },
  {
    id: "risk",
    label: "Kiểm tra rủi ro",
    desc: "Ví âm, ngân sách vượt, nợ đến hạn",
    mode: "risk",
    icon: ShieldAlert,
    color: "text-yellow-500",
    prompt: "Kiểm tra rủi ro tài chính hiện tại: ví âm hoặc sắp cạn, ngân sách vượt/sắp vượt, nợ đến hạn. Xếp theo mức độ khẩn cấp.",
  },
];

/** Id tam cho tin nhan tren giao dien (chua co id DB) */
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

/** Thay the hanh dong (theo id) bang trang thai moi trong moi tin nhan co chua no */
const updateActionIn = (messages: AiChatUiMessage[], action: AiAction) =>
  messages.map((m) =>
    m.actions?.some((a) => a.id === action.id)
      ? { ...m, actions: m.actions.map((a) => (a.id === action.id ? action : a)) }
      : m
  );

/** Phien chat tu server -> tin nhan giao dien (gan lai the hanh dong theo id) */
export const sessionToMessages = (detail: AiChatSessionDetail): AiChatUiMessage[] => {
  const actionsById = new Map(detail.actions.map((a) => [a.id, a]));
  return detail.messages.map((m) => ({
    id: `db-${m.id}`,
    role: m.role,
    content: m.content,
    mode: m.metadata?.mode,
    model: m.metadata?.model,
    steps: m.metadata?.toolsUsed?.map((t, i) => ({
      id: `${m.id}-${i}`,
      name: t.name,
      label: t.name,
      status: t.ok ? "done" : "error",
    })),
    actions: (m.metadata?.actionIds || []).map((id) => actionsById.get(id)).filter(Boolean) as AiAction[],
    timestamp: new Date(m.createdAt),
  }));
};

/** Tuy chon cua useAiChat (xem mo ta ngay duoi) */
interface Options {
  welcome: AiChatUiMessage;
  maxMessages?: number;
  onSessionChanged?: (sessionId: number) => void;
}

/** welcome: tin nhan chao luon dung dau; maxMessages: gioi han so tin nhan giu tren giao dien */
export function useAiChat({ welcome, maxMessages = 80, onSessionChanged }: Options) {
  const [messages, setMessages] = useState<AiChatUiMessage[]>([welcome]);
  const [mode, setMode] = useState<AiMode>("advisor");
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Giu callback moi nhat trong ref: khong phai tao lai ham send moi khi component cha render
  const onSessionChangedRef = useRef(onSessionChanged);
  onSessionChangedRef.current = onSessionChanged;

  const refreshStatus = useCallback(() => {
    aiService.status().then(setStatus).catch(() => {});
  }, []);

  useEffect(() => {
    refreshStatus();
    return () => abortRef.current?.abort();
  }, [refreshStatus]);

  // Sua 1 tin nhan theo id (dung de noi them chu / buoc tool vao cau tra loi dang stream)
  const patchAssistant = useCallback((id: string, fn: (m: AiChatUiMessage) => AiChatUiMessage) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? fn(m) : m)));
  }, []);

  const send = useCallback(
    async (text: string, selectedMode: AiMode = mode) => {
      const clean = text.trim();
      if (!clean || loading) return;
      setMode(selectedMode);
      const assistantId = uid();
      setMessages((prev) => {
        const next = [
          ...prev,
          { id: uid(), role: "user" as const, content: clean, mode: selectedMode, timestamp: new Date() },
          { id: assistantId, role: "assistant" as const, content: "", mode: selectedMode, steps: [], actions: [], streaming: true, timestamp: new Date() },
        ];
        // Them cau hoi + 1 tin nhan AI rong (se duoc dien dan); qua gioi han thi bo tin cu, giu tin chao
        return next.length > maxMessages ? [welcome, ...next.slice(-(maxMessages - 1))] : next;
      });
      setLoading(true);
      const controller = new AbortController();
      abortRef.current = controller;

      // Xu ly tung su kien stream: session -> nho id phien; text -> noi chu; tool_start / tool_end -> buoc tool;
      // action -> them the xac nhan; done -> ket thuc; error -> hien loi trong tin nhan
      const onEvent = (e: AiStreamEvent) => {
        switch (e.type) {
          case "session":
            setSessionId(e.sessionId);
            break;
          case "text":
            patchAssistant(assistantId, (m) => ({ ...m, content: m.content + e.delta }));
            break;
          case "tool_start":
            patchAssistant(assistantId, (m) => ({
              ...m,
              steps: [...(m.steps || []), { id: e.id, name: e.name, label: e.label, status: "running" }],
            }));
            break;
          case "tool_end":
            patchAssistant(assistantId, (m) => ({
              ...m,
              steps: (m.steps || []).map((s) =>
                s.id === e.id ? { ...s, status: e.ok ? "done" : "error", summary: e.summary } : s
              ),
            }));
            break;
          case "action":
            patchAssistant(assistantId, (m) => ({ ...m, actions: [...(m.actions || []), e.action] }));
            break;
          case "done":
            patchAssistant(assistantId, (m) => ({ ...m, content: e.answer || m.content, model: e.model, streaming: false }));
            if (e.sessionId) onSessionChangedRef.current?.(e.sessionId);
            break;
          case "error":
            patchAssistant(assistantId, (m) => ({
              ...m,
              content: `${m.content ? `${m.content}\n\n` : ""}⚠️ ${e.message}`,
              streaming: false,
              error: true,
            }));
            break;
        }
      };

      try {
        await aiService.chatStream({ message: clean, mode: selectedMode, sessionId }, onEvent, controller.signal);
      } catch (err) {
        if (controller.signal.aborted) {
          patchAssistant(assistantId, (m) => ({ ...m, content: m.content || "_Đã dừng._", streaming: false }));
        } else {
          const message = err instanceof AiStreamError ? err.message : getErrorMessage(err, "AI chưa phản hồi được");
          toast.error(message);
          patchAssistant(assistantId, (m) => ({ ...m, content: `⚠️ ${message}`, streaming: false, error: true }));
        }
      } finally {
        patchAssistant(assistantId, (m) => (m.streaming ? { ...m, streaming: false } : m));
        setLoading(false);
        abortRef.current = null;
        refreshStatus();
      }
    },
    [loading, mode, sessionId, maxMessages, welcome, patchAssistant, refreshStatus]
  );

  // Nut "Dung": huy request dang stream
  const stop = useCallback(() => abortRef.current?.abort(), []);

  const confirmAction = useCallback(async (id: number) => {
    try {
      const action = await aiService.confirmAction(id);
      setMessages((prev) => updateActionIn(prev, action));
      toast.success("Đã thực hiện");
    } catch (err) {
      toastError(err, "Không thực hiện được");
      // lay lai trang thai moi nhat (vd het han / da xu ly o tab khac)
      setMessages((prev) =>
        prev.map((m) =>
          m.actions?.some((a) => a.id === id)
            ? { ...m, actions: m.actions.map((a) => (a.id === id ? { ...a, error: getErrorMessage(err) } : a)) }
            : m
        )
      );
    }
  }, []);

  const cancelAction = useCallback(async (id: number) => {
    try {
      const action = await aiService.cancelAction(id);
      setMessages((prev) => updateActionIn(prev, action));
    } catch (err) {
      toastError(err, "Không hủy được");
    }
  }, []);

  // Cuoc tro chuyen moi: huy request dang chay, xoa tin nhan, quay ve che do mac dinh
  const reset = useCallback(() => {
    abortRef.current?.abort();
    setMessages([welcome]);
    setMode("advisor");
    setSessionId(null);
  }, [welcome]);

  // Mo lai 1 phien cu tu lich su
  const loadSession = useCallback(
    async (id: number) => {
      abortRef.current?.abort();
      try {
        const detail = await aiService.getSession(id);
        setSessionId(id);
        setMessages([welcome, ...sessionToMessages(detail)]);
      } catch (err) {
        toastError(err, "Không tải được phiên chat");
      }
    },
    [welcome]
  );

  return {
    messages,
    mode,
    setMode,
    sessionId,
    loading,
    status,
    send,
    stop,
    confirmAction,
    cancelAction,
    reset,
    loadSession,
  };
}
