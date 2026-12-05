/**
 * The "Bo nho AI" trong Cai dat: xem / them / xoa nhung dieu tro ly AI nho ve nguoi dung
 * (AI tu ghi khi duoc dan "nho giup...", hoac nguoi dung tu them). Toi da 50 muc.
 */

import { useEffect, useState, type FormEvent } from "react";
import { Bot, Brain, Plus, Trash2, User } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { aiService, type AiMemory, type AiMemoryCategory } from "@/services/aiService";
import { formatDate } from "@/lib/utils";
import { toastError } from "@/lib/notify";

// Bang gioi han o backend (ai/memory.js); day roi thi backend bo muc cu nhat do AI tu ghi
const MAX_MEMORIES = 50;
const CATEGORY_LABELS: Record<AiMemoryCategory, string> = {
  fact: "Thông tin",
  goal: "Mục tiêu",
  preference: "Thói quen / sở thích",
};

/** Xem / them / xoa nhung dieu tro ly AI ghi nho ve nguoi dung (dung lai o cac cuoc tro chuyen sau) */
export function AiMemoryCard() {
  // null = dang tai
  const [items, setItems] = useState<AiMemory[] | null>(null);
  const [content, setContent] = useState("");
  const [category, setCategory] = useState<AiMemoryCategory>("fact");
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    aiService
      .listMemories()
      .then(setItems)
      .catch(() => setItems([]));
  }, []);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const text = content.trim();
    if (text.length < 3) return;
    setSaving(true);
    try {
      const memory = await aiService.addMemory(text, category);
      // Them len dau. Trung noi dung thi backend tra lai muc cu (chi cap nhat thoi gian) -> bo ban cu khoi danh sach truoc
      setItems((prev) => [memory, ...(prev || []).filter((m) => m.id !== memory.id)]);
      setContent("");
      toast.success("Đã thêm vào bộ nhớ AI");
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  // Xoa lac quan: an ngay khoi danh sach; API loi thi khoi phuc danh sach cu
  const remove = async (id: number) => {
    const before = items;
    setItems((prev) => (prev || []).filter((m) => m.id !== id));
    try {
      await aiService.deleteMemory(id);
    } catch (err) {
      setItems(before);
      toastError(err);
    }
  };

  const clearAll = async () => {
    setClearing(true);
    try {
      await aiService.clearMemories();
      setItems([]);
      setConfirmClear(false);
      toast.success("Đã xóa toàn bộ bộ nhớ AI");
    } catch (err) {
      toastError(err);
    } finally {
      setClearing(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Brain className="size-5" /> Bộ nhớ AI
          {items && (
            <span className="ml-auto text-xs font-normal text-muted-foreground">
              {items.length}/{MAX_MEMORIES}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Trợ lý dùng những điều này để tư vấn sát hơn ở các cuộc trò chuyện sau. AI tự ghi khi bạn nói “nhớ giúp…”, bạn có thể
          thêm hoặc xóa bất kỳ lúc nào. Không lưu mật khẩu, OTP hay số thẻ.
        </p>

        <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={300}
            placeholder="Ví dụ: Lương về ngày 10 hằng tháng"
            aria-label="Điều cần ghi nhớ"
            className="flex-1"
          />
          <Select value={category} onValueChange={(v) => setCategory(v as AiMemoryCategory)}>
            <SelectTrigger aria-label="Loại ghi nhớ" className="sm:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(CATEGORY_LABELS) as AiMemoryCategory[]).map((key) => (
                <SelectItem key={key} value={key}>
                  {CATEGORY_LABELS[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="submit" loading={saving} disabled={content.trim().length < 3}>
            <Plus className="size-4" /> Thêm
          </Button>
        </form>

        {items === null ? (
          <p className="text-sm text-muted-foreground">Đang tải...</p>
        ) : items.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            Chưa ghi nhớ điều gì. Hãy thử nói với trợ lý: “Nhớ giúp mình đang tiết kiệm mua xe”.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border" aria-label="Danh sách ghi nhớ">
            {items.map((m) => (
              <li key={m.id} className="flex items-start gap-3 p-3">
                <span className="mt-0.5 text-muted-foreground" title={m.source === "agent" ? "AI tự ghi" : "Bạn thêm"}>
                  {m.source === "agent" ? <Bot className="size-4" /> : <User className="size-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm">{m.content}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {CATEGORY_LABELS[m.category]} · {formatDate(m.updatedAt)}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="shrink-0"
                  onClick={() => remove(m.id)}
                  aria-label={`Xóa: ${m.content}`}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}

        {!!items?.length && (
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => setConfirmClear(true)}>
              Xóa tất cả
            </Button>
          </div>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Xóa toàn bộ bộ nhớ AI?"
        description="Trợ lý sẽ quên mọi điều đã ghi nhớ về bạn. Lịch sử trò chuyện không bị ảnh hưởng."
        confirmText="Xóa tất cả"
        loading={clearing}
        onConfirm={clearAll}
      />
    </Card>
  );
}
