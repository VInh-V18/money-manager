/**
 * Cac mau giao dien dung chung cho chat AI (trang /ai, nut chat noi, hop thoai ghi nhanh):
 * hien cau tra loi markdown, nut sao chep, chip cac buoc AI dang tra cuu du lieu, the xac nhan thao tac AI de xuat.
 */

import { memo, useCallback, useState } from "react";
import ReactMarkdown from "react-markdown";
import { AlertTriangle, ArrowRightLeft, BookmarkCheck, Check, CheckCircle2, CircleSlash, Clock, Copy, HandCoins, Loader2, Receipt, Search, Target, XCircle, Repeat } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AiAction } from "@/services/aiService";
import type { AiChatUiMessage, AiToolStep } from "@/hooks/useAiChat";

/** Ten cong cu (tool) AI o backend goi -> nhan tieng Viet tren chip; ten khong co o day -> dung label server gui */
const TOOL_LABELS: Record<string, string> = {
  get_financial_overview: "Xem tổng quan tài chính",
  search_transactions: "Tra cứu giao dịch",
  summarize_spending: "Thống kê thu chi",
  compare_periods: "So sánh các kỳ",
  get_budgets: "Xem ngân sách",
  get_goals_and_debts: "Xem mục tiêu & nợ",
  get_upcoming_bills: "Xem khoản sắp đến hạn",
  forecast_cashflow: "Dự báo dòng tiền",
  detect_anomalies: "Phát hiện bất thường",
  propose_transaction: "Soạn giao dịch",
  propose_transfer: "Soạn lệnh chuyển ví",
  propose_goal_contribution: "Soạn khoản nạp mục tiêu",
  propose_debt_payment: "Soạn khoản trả nợ",
  find_recurring_payments: "Tìm khoản lặp lại",
  propose_fixed_expense: "Soạn khoản chi cố định",
  remember: "Ghi nhớ",
  forget: "Quên điều đã nhớ",
};

/** Cong cu bo nho: hien luon noi dung da nho/quen tren chip (nguoi dung thay AI vua luu gi) */
const MEMORY_TOOLS = new Set(["remember", "forget"]);

/**
 * Hien cau tra loi dang markdown. react-markdown mac dinh KHONG hien HTML tho -> noi dung AI khong chen duoc the / script.
 * Tieu de h1-h3 thu nho thanh doan in dam cho vua khung chat; memo: tin nhan khong doi thi khong ve lai.
 */
export const MarkdownContent = memo(function MarkdownContent({
  text,
  compact = false,
}: {
  text: string;
  compact?: boolean;
}) {
  return (
    <ReactMarkdown
      components={{
        p: ({ children }) => <p className={cn("break-words last:mb-0", compact ? "mb-1" : "mb-2")}>{children}</p>,
        strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
        em: ({ children }) => <em className="italic">{children}</em>,
        ul: ({ children }) => <ul className={cn("list-disc space-y-0.5", compact ? "my-1 ml-4" : "my-2 ml-5")}>{children}</ul>,
        ol: ({ children }) => <ol className={cn("list-decimal space-y-0.5", compact ? "my-1 ml-4" : "my-2 ml-5")}>{children}</ol>,
        li: ({ children }) => <li>{children}</li>,
        h1: ({ children }) => <p className="mb-1 font-bold text-foreground">{children}</p>,
        h2: ({ children }) => <p className="mb-1 font-semibold text-foreground">{children}</p>,
        h3: ({ children }) => <p className="mb-0.5 font-medium text-foreground">{children}</p>,
        code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{children}</code>,
        blockquote: ({ children }) => (
          <blockquote className="border-l-2 border-primary/40 pl-2 italic text-muted-foreground">{children}</blockquote>
        ),
        table: ({ children }) => (
          <div className="my-2 overflow-x-auto">
            <table className="w-full border-collapse text-xs">{children}</table>
          </div>
        ),
        th: ({ children }) => <th className="border-b px-2 py-1 text-left font-medium">{children}</th>,
        td: ({ children }) => <td className="border-b border-border/50 px-2 py-1">{children}</td>,
        hr: () => <hr className="my-2 border-border" />,
      }}
    >
      {text}
    </ReactMarkdown>
  );
});

/** Nut sao chep noi dung tin nhan; hien "Da sao chep" trong 1,5 giay */
export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(() => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }, [text]);
  return (
    <button
      type="button"
      onClick={copy}
      className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground/60 transition-colors hover:bg-muted hover:text-muted-foreground"
      title="Sao chép"
    >
      {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
      {copied ? "Đã sao chép" : "Sao chép"}
    </button>
  );
}

/** Chip cac buoc AI tra cuu (dang chay / xong / loi); cong cu ghi nho / quen hien luon noi dung vua luu */
export function ToolSteps({ steps }: { steps: AiToolStep[] }) {
  if (!steps.length) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-1.5">
      {steps.map((s) => (
        <span
          key={s.id}
          title={s.summary}
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]",
            s.status === "running" && "border-primary/30 bg-primary/5 text-primary",
            s.status === "done" && "border-border bg-background text-muted-foreground",
            s.status === "error" && "border-destructive/30 bg-destructive/5 text-destructive"
          )}
        >
          {s.status === "running" ? (
            <Loader2 className="size-3 animate-spin" />
          ) : s.status === "done" ? (
            MEMORY_TOOLS.has(s.name) ? <BookmarkCheck className="size-3" /> : <Search className="size-3" />
          ) : (
            <XCircle className="size-3" />
          )}
          {MEMORY_TOOLS.has(s.name) && s.status === "done" && s.summary ? (
            <span className="max-w-[260px] truncate">{s.summary}</span>
          ) : (
            TOOL_LABELS[s.name] || s.label
          )}
        </span>
      ))}
    </div>
  );
}

/** Icon theo loai thao tac AI de xuat */
const KIND_ICON = {
  create_transaction: Receipt,
  transfer: ArrowRightLeft,
  goal_contribution: Target,
  debt_payment: HandCoins,
  create_fixed_expense: Repeat,
} as const;

/** The xac nhan 1 thao tac AI de xuat (tao giao dich, chuyen vi, tra no...): backend chi thuc hien khi nguoi dung bam Xac nhan */
export function ActionCard({
  action,
  onConfirm,
  onCancel,
}: {
  action: AiAction;
  onConfirm: (id: number) => Promise<void>;
  onCancel: (id: number) => Promise<void>;
}) {
  const [busy, setBusy] = useState<"confirm" | "cancel" | null>(null);
  const Icon = KIND_ICON[action.kind] || Receipt;
  // Qua han xac nhan nhung server chua doi trang thai -> hien nhu da het han
  const expired = action.status === "pending" && new Date(action.expiresAt) < new Date();
  const status = expired ? "expired" : action.status;

  const run = async (kind: "confirm" | "cancel") => {
    setBusy(kind);
    try {
      await (kind === "confirm" ? onConfirm : onCancel)(action.id);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className={cn(
        "mt-2 rounded-lg border bg-background p-3 text-sm shadow-sm",
        status === "pending" && "border-primary/40",
        status === "executed" && "border-success/40"
      )}
    >
      <div className="mb-2 flex items-start gap-2">
        <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Icon className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-medium leading-snug text-foreground">{action.preview.title}</p>
          <p className="text-[11px] text-muted-foreground">
            {status === "pending" && "AI đề xuất — chưa có thay đổi nào cho tới khi bạn xác nhận"}
            {status === "executed" && "Đã thực hiện"}
            {status === "cancelled" && "Đã hủy"}
            {status === "expired" && "Đề xuất đã hết hạn"}
            {status === "failed" && "Thất bại"}
          </p>
        </div>
        {status === "executed" && <CheckCircle2 className="size-5 shrink-0 text-success" />}
        {status === "cancelled" && <CircleSlash className="size-5 shrink-0 text-muted-foreground" />}
        {status === "expired" && <Clock className="size-5 shrink-0 text-muted-foreground" />}
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        {action.preview.fields.map((f) => (
          <div key={f.label} className="contents">
            <dt className="text-muted-foreground">{f.label}</dt>
            <dd className="break-words font-medium text-foreground">{f.value}</dd>
          </div>
        ))}
      </dl>

      {/* Canh bao cua de xuat (vd vuot ngan sach) + loi cua lan bam Xac nhan truoc (neu con cho) */}
      {[...action.preview.warnings, ...(action.error && status === "pending" ? [action.error] : [])].map((w) => (
        <p key={w} className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-500/10 px-2 py-1 text-xs">
          <AlertTriangle className="mt-0.5 size-3 shrink-0 text-yellow-600" />
          <span className="text-yellow-700 dark:text-yellow-400">{w}</span>
        </p>
      ))}

      {status === "pending" && (
        <div className="mt-3 flex gap-2">
          <Button size="sm" className="flex-1" onClick={() => run("confirm")} loading={busy === "confirm"} disabled={busy !== null}>
            Xác nhận
          </Button>
          <Button size="sm" variant="outline" onClick={() => run("cancel")} loading={busy === "cancel"} disabled={busy !== null}>
            Hủy
          </Button>
        </div>
      )}
    </div>
  );
}

/** 3 cham nhap nhay khi AI dang tra loi */
export function TypingDots({ label = "AI đang suy nghĩ..." }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className="size-1.5 animate-bounce rounded-full bg-primary" />
      <span className="size-1.5 animate-bounce rounded-full bg-primary [animation-delay:0.15s]" />
      <span className="size-1.5 animate-bounce rounded-full bg-primary [animation-delay:0.3s]" />
      {label}
    </span>
  );
}

/** Noi dung tin nhan cua AI: buoc tool + van ban stream + the xac nhan */
export function AssistantMessageBody({
  message,
  compact = false,
  onConfirm,
  onCancel,
}: {
  message: AiChatUiMessage;
  compact?: boolean;
  onConfirm: (id: number) => Promise<void>;
  onCancel: (id: number) => Promise<void>;
}) {
  const running = message.steps?.some((s) => s.status === "running");
  return (
    <>
      {message.steps && <ToolSteps steps={message.steps} />}
      {message.content ? (
        <div className={cn("text-sm", compact ? "leading-6 text-muted-foreground" : "leading-relaxed text-foreground/90")}>
          <MarkdownContent text={message.content} compact={compact} />
          {message.streaming && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-primary align-middle" />}
        </div>
      ) : (
        message.streaming && <TypingDots label={running ? "Đang tra cứu dữ liệu..." : "AI đang suy nghĩ..."} />
      )}
      {message.actions?.map((a) => (
        <ActionCard key={a.id} action={a} onConfirm={onConfirm} onCancel={onCancel} />
      ))}
    </>
  );
}
