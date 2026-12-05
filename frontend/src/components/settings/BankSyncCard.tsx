/**
 * The "Tu ghi giao dich tu ngan hang" trong Cai dat. SePay / Casso doc bien dong so du tai khoan ngan hang
 * va goi webhook ve backend -> moi khoan tien vao / ra thanh 1 giao dich (tu phan loai, khop giao dich da nhap tay).
 *  - tao ket noi -> hien URL webhook + khoa DUY NHAT 1 lan de dan vao trang quan tri SePay / Casso
 *  - doi URL (xoay khoa) khi nghi bi lo; tam tat; xoa
 *  - lich su 50 bien dong gan nhat, ghi lai cac khoan loi / chua gan vi
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Landmark, Plus, Trash2, Copy, RefreshCw, History, Pencil, AlertTriangle, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import {
  bankService,
  BANK_PROVIDER_LABEL,
  type BankConnection,
  type BankEvent,
  type BankEventStatus,
  type BankProvider,
  type BankSecret,
} from "@/services/bankService";
import { walletService } from "@/services/walletService";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils";
import type { Wallet } from "@/types";
import { toastError } from "@/lib/notify";

/** Du lieu form ket noi. Select chi nhan chuoi: walletId de dang chuoi, NO_WALLET = khong co vi mac dinh */
interface FormState {
  provider: BankProvider;
  name: string;
  walletId: string;
  accountMap: Array<{ accountNumber: string; walletId: string }>;
  autoCategorize: boolean;
  matchManual: boolean;
  notify: boolean;
}

// Gia tri "khong chon vi" (Radix Select khong cho gia tri rong)
const NO_WALLET = "none";

const emptyForm = (walletId = NO_WALLET): FormState => ({
  provider: "sepay",
  name: "",
  walletId,
  accountMap: [],
  autoCategorize: true,
  matchManual: true,
  notify: true,
});

/** Nhan + mau cho trang thai tung bien dong */
const STATUS: Record<BankEventStatus, { label: string; variant: "success" | "secondary" | "warning" | "destructive" }> = {
  imported: { label: "Đã ghi", variant: "success" },
  matched: { label: "Khớp giao dịch tay", variant: "secondary" },
  ignored: { label: "Chưa gắn ví", variant: "warning" },
  failed: { label: "Lỗi", variant: "destructive" },
};

/** Huong dan dan webhook theo tung dich vu (hien cung URL sau khi tao) */
const SETUP_STEPS: Record<BankProvider, string[]> = {
  sepay: [
    "Đăng nhập SePay, liên kết tài khoản ngân hàng của bạn (nếu chưa).",
    "Mở mục WebHooks → thêm webhook mới, chọn sự kiện tiền vào và tiền ra.",
    "Dán URL bên dưới. Kiểu xác thực: “Không” (URL đã chứa khoá bí mật) hoặc “API Key” với khoá bên dưới.",
    "Bấm gửi thử / chờ giao dịch tiếp theo — giao dịch sẽ hiện trong “Lịch sử” của kết nối này.",
  ],
  casso: [
    "Đăng nhập Casso, liên kết tài khoản ngân hàng của bạn (nếu chưa).",
    "Mở phần cấu hình Webhook → thêm webhook mới.",
    "Dán URL bên dưới (nếu có ô khoá bảo mật / secure token, dán khoá bên dưới).",
    "Bấm gửi thử / chờ giao dịch tiếp theo — giao dịch sẽ hiện trong “Lịch sử” của kết nối này.",
  ],
};

/** Sao chep vao clipboard, bao ket qua bang toast */
const copy = (text: string, what: string) =>
  navigator.clipboard?.writeText(text).then(
    () => toast.success(`Đã sao chép ${what}`),
    () => toast.error("Không sao chép được — hãy chọn và sao chép thủ công")
  );

export function BankSyncCard() {
  const [connections, setConnections] = useState<BankConnection[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<BankConnection | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  // URL + khoa vua tao / vua doi: chi co trong bo nho, dong hop thoai la mat (server khong tra lai lan nua)
  const [secret, setSecret] = useState<BankSecret | null>(null);
  const [deleting, setDeleting] = useState<BankConnection | null>(null);
  const [rotating, setRotating] = useState<BankConnection | null>(null);
  const [busy, setBusy] = useState(false);
  const [historyOf, setHistoryOf] = useState<BankConnection | null>(null);
  const [events, setEvents] = useState<BankEvent[] | null>(null);

  // Bien dong tai khoan ngan hang Viet Nam la VND -> chi cho ghi vao vi VND dang hoat dong
  const vndWallets = useMemo(() => wallets.filter((w) => w.isActive && (w.currency || "VND").toUpperCase() === "VND"), [wallets]);
  const walletName = (id: number | null) => wallets.find((w) => w.id === id)?.name ?? (id ? `#${id}` : "—");

  const load = useCallback(async () => {
    try {
      const [list, walletData] = await Promise.all([bankService.list(), walletService.list()]);
      setConnections(list);
      setWallets(walletData.wallets ?? []);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Mo form: conn = null -> tao moi (chon san vi VND dau tien), co conn -> sua
  const openForm = (conn: BankConnection | null) => {
    setEditing(conn);
    setForm(
      conn
        ? {
            provider: conn.provider,
            name: conn.name,
            walletId: conn.walletId ? String(conn.walletId) : NO_WALLET,
            accountMap: conn.accountMap.map((m) => ({ accountNumber: m.accountNumber, walletId: String(m.walletId) })),
            autoCategorize: conn.autoCategorize,
            matchManual: conn.matchManual,
            notify: conn.notify,
          }
        : { ...emptyForm(vndWallets[0] ? String(vndWallets[0].id) : NO_WALLET), name: "Tài khoản ngân hàng" }
    );
    setFormOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    // Bo dong chua nhap du so tai khoan / vi
    const accountMap = form.accountMap
      .filter((m) => m.accountNumber.trim() && m.walletId)
      .map((m) => ({ accountNumber: m.accountNumber.trim(), walletId: Number(m.walletId) }));
    const walletId = form.walletId === NO_WALLET ? null : Number(form.walletId);
    if (!walletId && !accountMap.length) return toast.error("Chọn ví nhận giao dịch hoặc gắn ít nhất một tài khoản với ví");
    setSaving(true);
    const settings = {
      name: form.name.trim(),
      walletId,
      accountMap,
      autoCategorize: form.autoCategorize,
      matchManual: form.matchManual,
      notify: form.notify,
    };
    try {
      // Sua: chi luu cai dat. Tao moi: backend tra URL + khoa -> mo hop thoai hien 1 lan
      if (editing) {
        await bankService.update(editing.id, settings);
        toast.success("Đã lưu kết nối");
      } else {
        setSecret(await bankService.create({ provider: form.provider, ...settings }));
      }
      setFormOpen(false);
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (conn: BankConnection) => {
    try {
      const updated = await bankService.update(conn.id, { isActive: !conn.isActive });
      setConnections((list) => list.map((c) => (c.id === conn.id ? updated : c)));
    } catch (err) {
      toastError(err);
    }
  };

  // Doi URL webhook: khoa cu het tac dung ngay, hien URL moi 1 lan
  const rotate = async () => {
    if (!rotating) return;
    setBusy(true);
    try {
      setSecret(await bankService.rotate(rotating.id));
      setRotating(null);
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await bankService.remove(deleting.id);
      setConnections((list) => list.filter((c) => c.id !== deleting.id));
      setDeleting(null);
      toast.success("Đã xoá kết nối");
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  // Mo hop thoai lich su: events = null (dang tai) roi tai 50 bien dong gan nhat
  const openHistory = async (conn: BankConnection) => {
    setHistoryOf(conn);
    setEvents(null);
    try {
      setEvents(await bankService.events(conn.id, { limit: 50 }));
    } catch (err) {
      toastError(err);
      setEvents([]);
    }
  };

  // Ghi lai 1 bien dong loi / chua gan vi (vd sau khi da gan so tai khoan voi vi)
  const retry = async (event: BankEvent) => {
    if (!historyOf) return;
    try {
      const result = await bankService.retry(historyOf.id, event.id);
      toast[result.status === "imported" || result.status === "matched" ? "success" : "error"](result.message);
      setEvents(await bankService.events(historyOf.id, { limit: 50 }));
      load();
    } catch (err) {
      toastError(err);
    }
  };

  // Sua 1 dong "so tai khoan -> vi"
  const setMapRow = (i: number, patch: Partial<FormState["accountMap"][number]>) =>
    setForm((f) => ({ ...f, accountMap: f.accountMap.map((m, j) => (j === i ? { ...m, ...patch } : m)) }));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Landmark className="size-5" />
          Tự ghi giao dịch từ ngân hàng
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Kết nối qua SePay hoặc Casso (dịch vụ đọc biến động số dư). Mỗi khoản tiền vào/ra tự thành giao dịch, tự phân loại theo quy tắc của bạn; khoản đã
          nhập tay sẽ được khớp, không ghi trùng.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <p className="text-sm text-muted-foreground">Đang tải…</p>
        ) : connections.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chưa có kết nối nào.</p>
        ) : (
          <ul className="space-y-2">
            {connections.map((c) => (
              <li key={c.id} className={`rounded-lg border p-3 ${c.isActive ? "" : "opacity-60"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 font-medium">
                      {c.name} <Badge variant="outline">{BANK_PROVIDER_LABEL[c.provider]}</Badge>
                      {!c.isActive && <Badge variant="secondary">Tạm tắt</Badge>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {c.walletId ? `Ví ${walletName(c.walletId)}` : "Chỉ tài khoản đã gắn"}
                      {c.accountMap.length ? ` · ${c.accountMap.length} tài khoản gắn ví riêng` : ""} · URL …{c.tokenHint} · {c.eventCount} giao dịch
                      {c.lastEventAt ? ` · gần nhất ${formatDateTime(c.lastEventAt)}` : ""}
                    </p>
                    {c.lastError && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-destructive">
                        <AlertTriangle className="size-3.5" /> {c.lastError}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openHistory(c)}>
                      <History className="size-4" /> Lịch sử
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => toggleActive(c)} aria-pressed={c.isActive}>
                      {c.isActive ? "Tạm tắt" : "Bật"}
                    </Button>
                    <Button size="icon-sm" variant="ghost" onClick={() => openForm(c)} aria-label={`Sửa kết nối ${c.name}`}>
                      <Pencil className="size-4" />
                    </Button>
                    <Button size="icon-sm" variant="ghost" onClick={() => setRotating(c)} aria-label={`Đổi URL webhook của ${c.name}`}>
                      <RefreshCw className="size-4" />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setDeleting(c)}
                      aria-label={`Xoá kết nối ${c.name}`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Button variant="outline" onClick={() => openForm(null)} disabled={!vndWallets.length}>
          <Plus className="size-4" /> Thêm kết nối
        </Button>
        {!loading && !vndWallets.length && <p className="text-xs text-muted-foreground">Cần ít nhất một ví VND đang hoạt động.</p>}
      </CardContent>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Sửa kết nối" : "Kết nối ngân hàng"}</DialogTitle>
            <DialogDescription>Ứng dụng chỉ nhận thông tin giao dịch, không bao giờ cần mật khẩu ngân hàng của bạn.</DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label>Dịch vụ</Label>
                <Select value={form.provider} onValueChange={(v) => setForm((f) => ({ ...f, provider: v as BankProvider }))} disabled={!!editing}>
                  <SelectTrigger aria-label="Dịch vụ">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sepay">SePay</SelectItem>
                    <SelectItem value="casso">Casso</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="bank-name">Tên gợi nhớ</Label>
                <Input id="bank-name" required maxLength={80} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Ghi vào ví</Label>
              <Select value={form.walletId} onValueChange={(v) => setForm((f) => ({ ...f, walletId: v }))}>
                <SelectTrigger aria-label="Ví mặc định">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_WALLET}>Không — chỉ tài khoản gắn bên dưới</SelectItem>
                  {vndWallets.map((w) => (
                    <SelectItem key={w.id} value={String(w.id)}>
                      {w.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Nhiều tài khoản? Gắn từng số tài khoản với ví</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setForm((f) => ({ ...f, accountMap: [...f.accountMap, { accountNumber: "", walletId: vndWallets[0] ? String(vndWallets[0].id) : "" }] }))}
                  // Toi da 20 tai khoan gan vi rieng
                  disabled={form.accountMap.length >= 20}
                >
                  <Plus className="size-4" /> Thêm
                </Button>
              </div>
              {form.accountMap.map((m, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                  <Input
                    aria-label={`Số tài khoản ${i + 1}`}
                    inputMode="numeric"
                    placeholder="Số tài khoản"
                    value={m.accountNumber}
                    onChange={(e) => setMapRow(i, { accountNumber: e.target.value })}
                    maxLength={40}
                  />
                  <Select value={m.walletId} onValueChange={(v) => setMapRow(i, { walletId: v })}>
                    <SelectTrigger aria-label={`Ví cho tài khoản ${i + 1}`}>
                      <SelectValue placeholder="Ví" />
                    </SelectTrigger>
                    <SelectContent>
                      {vndWallets.map((w) => (
                        <SelectItem key={w.id} value={String(w.id)}>
                          {w.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Bỏ tài khoản ${i + 1}`}
                    onClick={() => setForm((f) => ({ ...f, accountMap: f.accountMap.filter((_, j) => j !== i) }))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
            <fieldset className="space-y-2 text-sm">
              <legend className="sr-only">Tuỳ chọn</legend>
              {(
                [
                  ["autoCategorize", "Tự phân loại theo quy tắc của tôi"],
                  ["matchManual", "Khớp với giao dịch đã nhập tay (không ghi trùng)"],
                  ["notify", "Thông báo mỗi khi có biến động"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2">
                  <input type="checkbox" className="size-4" checked={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.checked }))} />
                  {label}
                </label>
              ))}
            </fieldset>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Huỷ
              </Button>
              <Button type="submit" loading={saving}>
                {editing ? "Lưu" : "Tạo URL webhook"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!secret} onOpenChange={(o) => !o && setSecret(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dán URL này vào {secret ? BANK_PROVIDER_LABEL[secret.connection.provider] : ""}</DialogTitle>
            <DialogDescription>URL chỉ hiện một lần và là khoá bí mật — ai có URL đều ghi được giao dịch vào ví này. Lộ URL thì bấm “Đổi URL”.</DialogDescription>
          </DialogHeader>
          {secret && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="bank-webhook-url">URL webhook</Label>
                <div className="flex gap-2">
                  <Input id="bank-webhook-url" readOnly value={secret.webhookUrl} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
                  <Button type="button" variant="outline" size="icon" onClick={() => copy(secret.webhookUrl, "URL")} aria-label="Sao chép URL webhook">
                    <Copy className="size-4" />
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="bank-webhook-key">Khoá (dùng khi chọn xác thực API Key)</Label>
                <div className="flex gap-2">
                  <Input id="bank-webhook-key" readOnly value={secret.token} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
                  <Button type="button" variant="outline" size="icon" onClick={() => copy(secret.token, "khoá")} aria-label="Sao chép khoá">
                    <Copy className="size-4" />
                  </Button>
                </div>
              </div>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                {SETUP_STEPS[secret.connection.provider].map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setSecret(null)}>Đã dán xong</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!historyOf} onOpenChange={(o) => !o && setHistoryOf(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Biến động gần đây · {historyOf?.name}</DialogTitle>
          </DialogHeader>
          {events === null ? (
            <p className="text-sm text-muted-foreground">Đang tải…</p>
          ) : events.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa nhận được biến động nào. Hãy gửi thử từ trang quản trị của dịch vụ.</p>
          ) : (
            <ul className="divide-y">
              {events.map((ev) => (
                <li key={ev.id} className="flex items-start justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm">
                      <span className={ev.type === "income" ? "font-medium text-success" : "font-medium"}>
                        {ev.type === "income" ? "+" : "−"}
                        {formatCurrency(ev.amount)}
                      </span>{" "}
                      <span className="text-muted-foreground">{ev.description || "(không có nội dung)"}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(ev.occurredDate)} {ev.occurredTime?.slice(0, 5) ?? ""}
                      {ev.accountNumber ? ` · TK ${ev.accountNumber}` : ""}
                      {ev.walletId ? ` · ví ${walletName(ev.walletId)}` : ""}
                    </p>
                    {ev.error && <p className="text-xs text-destructive">{ev.error}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Badge variant={STATUS[ev.status].variant}>{STATUS[ev.status].label}</Badge>
                    {(ev.status === "failed" || ev.status === "ignored") && (
                      <Button size="icon-sm" variant="ghost" onClick={() => retry(ev)} aria-label="Ghi lại giao dịch này">
                        <RotateCcw className="size-4" />
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!rotating}
        onOpenChange={(o) => !o && setRotating(null)}
        title="Đổi URL webhook?"
        description="URL cũ ngừng hoạt động ngay. Bạn cần dán URL mới vào trang quản trị SePay/Casso."
        confirmText="Đổi URL"
        variant="default"
        loading={busy}
        onConfirm={rotate}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Xoá kết nối?"
        description="Giao dịch đã ghi giữ nguyên. Nhớ xoá webhook bên SePay/Casso."
        loading={busy}
        onConfirm={remove}
      />
    </Card>
  );
}
