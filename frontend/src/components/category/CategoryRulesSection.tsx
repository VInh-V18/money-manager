/**
 * Muc "Quy tac tu phan loai" trong trang Danh muc (theo tab thu / chi dang chon):
 *  - quy tac cua nguoi dung: mo ta chua / bat dau bang / trung tu khoa (+ khoang tien, vi) -> gan danh muc
 *  - quy tac tu hoc: he thong nho moi lan nguoi dung chon danh muc cho 1 mo ta (an sau nut "Tu hoc")
 *  - o "Thu mot mo ta" de xem mo ta se duoc gan danh muc nao
 *  - "Phan loai giao dich cu": xem truoc so giao dich chua co danh muc se duoc gan, xac nhan moi ghi
 * Backend dung cung bo quy tac cho nhap tay, nhap sao ke, nhap nhanh bang AI va giao dich ngan hang tu do ve.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Pencil, Trash2, Wand2, Sparkles, FlaskConical, Pin, ChevronDown, ChevronUp } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { CurrencyInput } from "@/components/common/CurrencyInput";
import { IconBubble } from "@/components/common/IconBubble";
import { categoryRuleService, MATCH_TYPE_LABEL, type CategoryRule, type RuleMatch, type RuleMatchType } from "@/services/categoryRuleService";
import { walletService } from "@/services/walletService";
import { formatCurrency } from "@/lib/utils";
import type { Category, Wallet } from "@/types";
import { toastError } from "@/lib/notify";

interface Props {
  type: "income" | "expense";
  categories: Category[];
}

/** Du lieu form them / sua quy tac. Select chi nhan chuoi: categoryId / walletId de dang chuoi, "any" = moi vi */
interface RuleForm {
  pattern: string;
  matchType: RuleMatchType;
  categoryId: string;
  minAmount: number | null;
  maxAmount: number | null;
  walletId: string;
  priority: number;
}

/** Form trong: mac dinh "chua", moi vi, uu tien 100 */
const emptyForm = (categoryId = ""): RuleForm => ({
  pattern: "",
  matchType: "contains",
  categoryId,
  minAmount: null,
  maxAmount: null,
  walletId: "any",
  priority: 100,
});

/** Mo ta dieu kien cua quy tac bang tieng Viet de doc nhanh trong danh sach */
const describeConditions = (rule: CategoryRule, wallets: Wallet[]) => {
  const parts: string[] = [];
  if (rule.minAmount !== null && rule.maxAmount !== null) parts.push(`${formatCurrency(rule.minAmount)} – ${formatCurrency(rule.maxAmount)}`);
  else if (rule.minAmount !== null) parts.push(`≥ ${formatCurrency(rule.minAmount)}`);
  else if (rule.maxAmount !== null) parts.push(`≤ ${formatCurrency(rule.maxAmount)}`);
  if (rule.walletId) parts.push(`ví ${wallets.find((w) => w.id === rule.walletId)?.name ?? `#${rule.walletId}`}`);
  return parts.join(" · ");
};

export function CategoryRulesSection({ type, categories }: Props) {
  const [rules, setRules] = useState<CategoryRule[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryRule | null>(null);
  const [form, setForm] = useState<RuleForm>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<CategoryRule | null>(null);
  const [clearLearnedOpen, setClearLearnedOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showLearned, setShowLearned] = useState(false);
  const [testText, setTestText] = useState("");
  const [testAmount, setTestAmount] = useState<number | null>(null);
  // Ket qua thu: undefined = chua thu, null = khong khop quy tac nao
  const [testResult, setTestResult] = useState<RuleMatch | null | undefined>(undefined);
  // Ket qua xem truoc "phan loai giao dich cu" (co gia tri = dang mo hop xac nhan)
  const [applyPreview, setApplyPreview] = useState<{ scanned: number; updated: number } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, walletData] = await Promise.all([categoryRuleService.list(), walletService.list()]);
      setRules(list);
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

  const typeCategories = useMemo(() => categories.filter((c) => c.type === type), [categories, type]);
  // Tach danh sach theo loai thu / chi va theo nguon (tu dat / tu hoc)
  const userRules = rules.filter((r) => r.type === type && r.source === "user");
  const learnedRules = rules.filter((r) => r.type === type && r.source === "learned");

  // Mo form: rule = null -> them moi (chon san danh muc dau tien), co rule -> sua
  const openForm = (rule: CategoryRule | null) => {
    setEditing(rule);
    setForm(
      rule
        ? {
            // quy tac tu hoc: label la mo ta goc, khoa that su la pattern (da rut gon)
            pattern: rule.source === "learned" ? rule.pattern : rule.label ?? rule.pattern,
            matchType: rule.matchType,
            categoryId: String(rule.categoryId),
            minAmount: rule.minAmount,
            maxAmount: rule.maxAmount,
            walletId: rule.walletId ? String(rule.walletId) : "any",
            priority: rule.priority,
          }
        : emptyForm(typeCategories[0] ? String(typeCategories[0].id) : "")
    );
    setFormOpen(true);
  };

  // Luu form (them / sua). Sua 1 quy tac tu hoc -> backend chuyen no thanh quy tac cua nguoi dung
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.categoryId) return toast.error("Chọn danh mục");
    setSaving(true);
    const body = {
      pattern: form.pattern.trim(),
      matchType: form.matchType,
      categoryId: Number(form.categoryId),
      // 0 = khong gioi han
      minAmount: form.minAmount || null,
      maxAmount: form.maxAmount || null,
      walletId: form.walletId === "any" ? null : Number(form.walletId),
      priority: form.priority,
    };
    try {
      if (editing) await categoryRuleService.update(editing.id, body);
      else await categoryRuleService.create(body);
      toast.success(editing ? "Đã cập nhật quy tắc" : "Đã thêm quy tắc");
      setFormOpen(false);
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  // Bat / tat tam 1 quy tac (cap nhat ngay trong danh sach, khong tai lai)
  const toggleActive = async (rule: CategoryRule) => {
    try {
      await categoryRuleService.update(rule.id, { isActive: !rule.isActive });
      setRules((list) => list.map((r) => (r.id === rule.id ? { ...r, isActive: !r.isActive } : r)));
    } catch (err) {
      toastError(err);
    }
  };

  /** Giu quy tac tu hoc lai thanh quy tac cua minh (khong bi thay the khi danh muc doi) */
  const pin = async (rule: CategoryRule) => {
    try {
      // Quy tac tu hoc co priority 1000: dua ve 100 nhu quy tac tu dat; cap nhat bat ky -> backend doi nguon thanh "user"
      await categoryRuleService.update(rule.id, { priority: rule.priority > 500 ? 100 : rule.priority });
      toast.success("Đã giữ thành quy tắc của bạn");
      load();
    } catch (err) {
      toastError(err);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await categoryRuleService.remove(deleting.id);
      setRules((list) => list.filter((r) => r.id !== deleting.id));
      setDeleting(null);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  // Xoa moi quy tac tu hoc (quy tac tu dat giu nguyen)
  const clearLearned = async () => {
    setBusy(true);
    try {
      const { deleted } = await categoryRuleService.clearLearned();
      toast.success(`Đã xoá ${deleted} quy tắc tự học`);
      setClearLearnedOpen(false);
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  // Thu 1 mo ta (va so tien neu co) xem khop quy tac nao; khong ghi gi
  const runTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testText.trim()) return;
    try {
      setTestResult(await categoryRuleService.test({ description: testText.trim(), type, ...(testAmount ? { amount: testAmount } : {}) }));
    } catch (err) {
      toastError(err);
    }
  };

  // Buoc 1 "phan loai giao dich cu": chay thu (dryRun) de dem; khong co gi khop thi chi bao, khong mo hop xac nhan
  const previewApply = async () => {
    setBusy(true);
    try {
      const result = await categoryRuleService.apply({ dryRun: true });
      if (!result.updated) toast.info(`Không có giao dịch chưa phân loại nào khớp quy tắc (đã xét ${result.scanned})`);
      else setApplyPreview(result);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  // Buoc 2: ghi that sau khi nguoi dung xac nhan
  const confirmApply = async () => {
    setBusy(true);
    try {
      const result = await categoryRuleService.apply({});
      toast.success(result.message);
      setApplyPreview(null);
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  // 1 dong quy tac: dieu kien, danh muc dich, so lan da dung va cac nut (giu lai / bat tat, sua, xoa)
  const renderRule = (rule: CategoryRule) => {
    const conditions = describeConditions(rule, wallets);
    return (
      <li key={rule.id} className={`flex items-center gap-3 p-3 ${rule.isActive ? "" : "opacity-50"}`}>
        {rule.category ? <IconBubble icon={rule.category.icon} color={rule.category.color} size="sm" /> : null}
        <div className="min-w-0 flex-1">
          <p className="text-sm">
            <span className="text-muted-foreground">Mô tả {MATCH_TYPE_LABEL[rule.matchType]} </span>
            <span className="font-medium">“{rule.source === "learned" ? rule.pattern : rule.label ?? rule.pattern}”</span>
            <span className="text-muted-foreground"> → </span>
            <span className="font-medium">{rule.category?.name ?? "?"}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {rule.source === "learned" && rule.label ? `Học từ “${rule.label}”` : null}
            {rule.source === "learned" && rule.label && (conditions || rule.hitCount) ? " · " : null}
            {conditions}
            {conditions && rule.hitCount ? " · " : null}
            {rule.hitCount ? `đã dùng ${rule.hitCount} lần` : null}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          {rule.source === "learned" ? (
            <Button size="icon-sm" variant="ghost" onClick={() => pin(rule)} title="Giữ thành quy tắc của tôi" aria-label="Giữ thành quy tắc của tôi">
              <Pin className="size-4" />
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => toggleActive(rule)}
              aria-pressed={rule.isActive}
              aria-label={rule.isActive ? "Tạm tắt quy tắc" : "Bật lại quy tắc"}
            >
              {rule.isActive ? "Tắt" : "Bật"}
            </Button>
          )}
          <Button size="icon-sm" variant="ghost" onClick={() => openForm(rule)} aria-label="Sửa quy tắc">
            <Pencil className="size-4" />
          </Button>
          <Button size="icon-sm" variant="ghost" onClick={() => setDeleting(rule)} className="text-destructive hover:text-destructive" aria-label="Xoá quy tắc">
            <Trash2 className="size-4" />
          </Button>
        </div>
      </li>
    );
  };

  return (
    <section className="mt-8" aria-labelledby="category-rules-heading">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="category-rules-heading" className="flex items-center gap-2 text-lg font-semibold">
            <Wand2 className="size-5" /> Quy tắc tự phân loại
          </h2>
          <p className="text-sm text-muted-foreground">
            Tự gán danh mục khi nhập tay, nhập sao kê, nhập nhanh bằng AI và giao dịch ngân hàng tự đổ về. Bạn sửa danh mục ở đâu, hệ thống tự học ở đó.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={previewApply} loading={busy && !applyPreview && !deleting && !clearLearnedOpen}>
            <Sparkles className="size-4" /> Phân loại giao dịch cũ
          </Button>
          <Button size="sm" onClick={() => openForm(null)} disabled={!typeCategories.length}>
            <Plus className="size-4" /> Thêm quy tắc
          </Button>
        </div>
      </div>

      <Card className="mb-3">
        <CardContent className="p-3">
          <form onSubmit={runTest} className="flex flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1 space-y-1">
              <Label htmlFor="rule-test-text">Thử một mô tả</Label>
              <Input
                id="rule-test-text"
                value={testText}
                onChange={(e) => {
                  setTestText(e.target.value);
                  setTestResult(undefined);
                }}
                placeholder="VD: GRAB*TRIP HCM, Tiền điện tháng 12…"
                maxLength={255}
              />
            </div>
            <div className="w-40 space-y-1">
              <Label htmlFor="rule-test-amount">Số tiền (tuỳ chọn)</Label>
              <CurrencyInput id="rule-test-amount" value={testAmount} onChange={(v) => setTestAmount(v || null)} />
            </div>
            <Button type="submit" variant="secondary" disabled={!testText.trim()}>
              <FlaskConical className="size-4" /> Thử
            </Button>
          </form>
          {testResult !== undefined && (
            <p className="mt-2 text-sm" role="status">
              {testResult ? (
                <>
                  → <span className="font-medium">{testResult.category.name}</span>{" "}
                  <span className="text-muted-foreground">({testResult.source === "user" ? "quy tắc của bạn" : "tự học"})</span>
                </>
              ) : (
                <span className="text-muted-foreground">Không khớp quy tắc nào — sẽ dùng từ khoá chung / AI.</span>
              )}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <p className="p-4 text-sm text-muted-foreground">Đang tải…</p>
          ) : userRules.length ? (
            <ul className="divide-y">{userRules.map(renderRule)}</ul>
          ) : (
            <p className="p-4 text-sm text-muted-foreground">
              Chưa có quy tắc. VD: mô tả chứa “grab” → Di chuyển; “highlands” → Cà phê.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Quy tac tu hoc: an sau nut de danh sach chinh gon */}
      {learnedRules.length > 0 && (
        <div className="mt-3">
          <div className="flex items-center justify-between">
            <Button variant="ghost" size="sm" onClick={() => setShowLearned((v) => !v)} aria-expanded={showLearned}>
              {showLearned ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
              Tự học <Badge variant="secondary" className="ml-1">{learnedRules.length}</Badge>
            </Button>
            {showLearned && (
              <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setClearLearnedOpen(true)}>
                Xoá tất cả tự học
              </Button>
            )}
          </div>
          {showLearned && (
            <Card className="mt-2">
              <CardContent className="p-0">
                <ul className="divide-y">{learnedRules.map(renderRule)}</ul>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Form them / sua quy tac */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Sửa quy tắc" : "Thêm quy tắc"}</DialogTitle>
            <DialogDescription>Không phân biệt hoa thường, có dấu hay không dấu; bỏ qua số.</DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="space-y-4">
            <div className="grid grid-cols-[auto_1fr] items-end gap-2">
              <div className="space-y-1">
                <Label>Mô tả</Label>
                <Select value={form.matchType} onValueChange={(v) => setForm((f) => ({ ...f, matchType: v as RuleMatchType }))}>
                  <SelectTrigger className="w-36" aria-label="Cách so khớp">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(MATCH_TYPE_LABEL) as RuleMatchType[]).map((m) => (
                      <SelectItem key={m} value={m}>
                        {MATCH_TYPE_LABEL[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="rule-pattern">Từ khoá</Label>
                <Input
                  id="rule-pattern"
                  required
                  minLength={2}
                  maxLength={120}
                  value={form.pattern}
                  onChange={(e) => setForm((f) => ({ ...f, pattern: e.target.value }))}
                  placeholder="VD: grab, highlands, tiền điện"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Gán vào danh mục</Label>
              <Select value={form.categoryId} onValueChange={(v) => setForm((f) => ({ ...f, categoryId: v }))}>
                <SelectTrigger aria-label="Danh mục">
                  <SelectValue placeholder="Chọn danh mục" />
                </SelectTrigger>
                <SelectContent>
                  {typeCategories.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="rule-min">Số tiền từ</Label>
                <CurrencyInput id="rule-min" value={form.minAmount} onChange={(v) => setForm((f) => ({ ...f, minAmount: v || null }))} placeholder="Không giới hạn" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="rule-max">đến</Label>
                <CurrencyInput id="rule-max" value={form.maxAmount} onChange={(v) => setForm((f) => ({ ...f, maxAmount: v || null }))} placeholder="Không giới hạn" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label>Chỉ ở ví</Label>
                <Select value={form.walletId} onValueChange={(v) => setForm((f) => ({ ...f, walletId: v }))}>
                  <SelectTrigger aria-label="Chỉ áp dụng ở ví">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Mọi ví</SelectItem>
                    {wallets.map((w) => (
                      <SelectItem key={w.id} value={String(w.id)}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="rule-priority">Ưu tiên (nhỏ = trước)</Label>
                <Input
                  id="rule-priority"
                  type="number"
                  min={1}
                  max={10000}
                  value={form.priority}
                  onChange={(e) => setForm((f) => ({ ...f, priority: Number(e.target.value) || 100 }))}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Huỷ
              </Button>
              <Button type="submit" loading={saving}>
                {editing ? "Cập nhật" : "Thêm"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Xoá quy tắc?"
        description="Giao dịch đã phân loại giữ nguyên danh mục."
        loading={busy}
        onConfirm={remove}
      />
      <ConfirmDialog
        open={clearLearnedOpen}
        onOpenChange={setClearLearnedOpen}
        title="Xoá mọi quy tắc tự học?"
        description="Hệ thống sẽ học lại từ những lần bạn chọn danh mục sau này. Quy tắc bạn tự đặt giữ nguyên."
        loading={busy}
        onConfirm={clearLearned}
      />
      <ConfirmDialog
        open={!!applyPreview}
        onOpenChange={(o) => !o && setApplyPreview(null)}
        title="Phân loại giao dịch cũ?"
        confirmText="Phân loại"
        variant="default"
        description={
          applyPreview
            ? `${applyPreview.updated}/${applyPreview.scanned} giao dịch chưa có danh mục khớp quy tắc và sẽ được gán danh mục. Giao dịch đã có danh mục không bị đổi.`
            : ""
        }
        loading={busy}
        onConfirm={confirmApply}
      />
    </section>
  );
}
