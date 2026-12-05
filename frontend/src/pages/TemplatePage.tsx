/**
 * Trang Mau chi nhanh (/templates): mau giao dich hay dung (ca phe, gui xe...) gom vi, danh muc, so tien mac dinh,
 * icon, mau; bam "Dung" la tao ngay 1 giao dich hom nay theo mau (backend dem so lan dung). Mau ghim hien dau tien.
 */

import { useEffect, useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, Pencil, Trash2, Zap, Pin } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/avatar";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { CurrencyInput } from "@/components/common/CurrencyInput";
import { IconBubble } from "@/components/common/IconBubble";
import { templateService } from "@/services/moduleServices";
import { formatCurrency } from "@/lib/utils";
import type { ExpenseTemplate } from "@/types";
import { DEFAULT_COLOR, PICKER_COLORS, TEMPLATE_ICONS } from "@/lib/palettes";
import { ColorPicker, IconPicker } from "@/components/common/Pickers";
import { FieldGroup, FormField } from "@/components/common/FormField";
import { toastError } from "@/lib/notify";
import { useReferenceData } from "@/hooks/useReferenceData";

/** Du lieu form mau; so tien mac dinh 0 = khong dat (luu null) */
const schema = z.object({
  walletId: z.number().int().positive(),
  categoryId: z.number().int().positive().nullable().optional(),
  name: z.string().min(1),
  defaultAmount: z.number().min(0).optional(),
  type: z.enum(["expense", "income"]),
  icon: z.string(),
  color: z.string(),
  isPinned: z.boolean(),
});
type FormData = z.infer<typeof schema>;


export default function TemplatePage() {
  const [items, setItems] = useState<ExpenseTemplate[]>([]);
  const { wallets, categories } = useReferenceData();
  const [loading, setLoading] = useState(true);
  const [usingId, setUsingId] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseTemplate | null>(null);
  const [deleting, setDeleting] = useState<ExpenseTemplate | null>(null);
  const [delLoading, setDelLoading] = useState(false);

  const { register, handleSubmit, reset, control, watch, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      walletId: 0,
      categoryId: null,
      name: "",
      defaultAmount: 0,
      type: "expense",
      icon: TEMPLATE_ICONS[0],
      color: DEFAULT_COLOR,
      isPinned: false,
    },
  });

  // Loai thu / chi dang chon: loc danh sach danh muc
  const txType = watch("type");

  const load = async () => {
    setLoading(true);
    try {
      setItems(await templateService.list());
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  // Mo form: t = null -> tao moi (chon san vi dau tien); co t -> sua
  const openForm = (t: ExpenseTemplate | null) => {
    setEditing(t);
    if (t) {
      reset({
        walletId: t.walletId || 0,
        categoryId: t.categoryId,
        name: t.name,
        defaultAmount: t.defaultAmount ? Number(t.defaultAmount) : 0,
        type: t.type,
        icon: t.icon,
        color: t.color,
        isPinned: t.isPinned,
      });
    } else {
      reset({
        walletId: wallets[0]?.id || 0,
        categoryId: null,
        name: "",
        defaultAmount: 0,
        type: "expense",
        icon: TEMPLATE_ICONS[0],
        color: DEFAULT_COLOR,
        isPinned: false,
      });
    }
    setFormOpen(true);
  };

  const onSubmit = async (data: FormData) => {
    try {
      const payload = {
        ...data,
        categoryId: data.categoryId || null,
        defaultAmount: data.defaultAmount || null,
      };
      if (editing) {
        await templateService.update(editing.id, payload);
        toast.success("Đã cập nhật");
      } else {
        await templateService.create(payload);
        toast.success("Đã tạo mẫu");
      }
      setFormOpen(false);
      load();
    } catch (err) {
      toastError(err);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setDelLoading(true);
    try {
      await templateService.remove(deleting.id);
      toast.success("Đã xoá");
      setDeleting(null);
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setDelLoading(false);
    }
  };

  // "Dung": tao giao dich tu mau (so tien = so tien mac dinh; mau khong co so tien thi backend bao loi)
  const applyTemplate = async (t: ExpenseTemplate) => {
    setUsingId(t.id);
    try {
      await templateService.use(t.id, {});
      toast.success(`Đã tạo giao dịch "${t.name}"`);
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setUsingId(null);
    }
  };

  const filteredCats = categories.filter((c) => c.type === txType);

  return (
    <div>
      <PageHeader
        title="Mẫu chi nhanh"
        description="1 click để tạo giao dịch thường dùng"
        action={<Button onClick={() => openForm(null)}><Plus className="size-4" /> Thêm mẫu</Button>}
      />

      {loading ? (
        <Card><CardContent className="p-8">Đang tải...</CardContent></Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Zap}
          title="Chưa có mẫu"
          description="Tạo mẫu cho cà phê, trà sữa, xăng... → 1 click tạo giao dịch"
          action={<Button onClick={() => openForm(null)}><Plus className="size-4" /> Tạo mẫu</Button>}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {items.map((t) => (
            <Card key={t.id} className="card-hover">
              <CardContent className="p-4">
                <div className="flex items-start justify-between mb-3">
                  <IconBubble icon={t.icon} color={t.color} size="lg" />
                  <div className="flex gap-1">
                    {t.isPinned && (
                      <span className="text-warning" title="Ghim">
                        <Pin className="size-4 fill-current" />
                      </span>
                    )}
                  </div>
                </div>
                <h3 className="font-semibold truncate">{t.name}</h3>
                {t.defaultAmount && (
                  <p className="text-lg font-bold mt-1" style={{ color: t.color }}>
                    {formatCurrency(t.defaultAmount)}
                  </p>
                )}
                <div className="flex items-center gap-2 mt-1">
                  <Badge variant={t.type === "income" ? "success" : "secondary"} className="text-xs">
                    {t.type === "income" ? "Thu" : "Chi"}
                  </Badge>
                  {t.usageCount > 0 && (
                    <span className="text-xs text-muted-foreground">{t.usageCount} lần</span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1 mt-3">
                  <Button
                    size="sm"
                    className="col-span-2"
                    onClick={() => applyTemplate(t)}
                    loading={usingId === t.id}
                  >
                    <Zap className="size-4" /> Dùng
                  </Button>
                  <Button size="icon-sm" variant="ghost" onClick={() => openForm(t)} aria-label={`Sửa mẫu ${t.name}`}>
                    <Pencil className="size-4" />
                  </Button>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="w-full mt-1 text-destructive hover:text-destructive"
                  onClick={() => setDeleting(t)}
                >
                  <Trash2 className="size-4" /> Xóa
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Form */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Sửa mẫu" : "Tạo mẫu mới"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <FormField label="Tên" error={errors.name?.message}>
              <Input {...register("name")} placeholder="VD: Cà phê, Trà sữa..." />
            </FormField>

            <div className="grid grid-cols-2 gap-3">
              <FormField label="Loại">
                {(p) => (
                  <Controller
                    control={control}
                    name="type"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger {...p}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="expense">Chi</SelectItem>
                          <SelectItem value="income">Thu</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                )}
              </FormField>
              <FormField label="Số tiền mặc định">
                {(p) => (
                  <Controller
                    control={control}
                    name="defaultAmount"
                    render={({ field }) => (
                      <CurrencyInput {...p} value={field.value} onChange={field.onChange} />
                    )}
                  />
                )}
              </FormField>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <FormField label="Ví">
                {(p) => (
                  <Controller
                    control={control}
                    name="walletId"
                    render={({ field }) => (
                      <Select value={String(field.value || "")} onValueChange={(v) => field.onChange(Number(v))}>
                        <SelectTrigger {...p}><SelectValue placeholder="Chọn ví" /></SelectTrigger>
                        <SelectContent>
                          {wallets.map((w) => (
                            <SelectItem key={w.id} value={String(w.id)}>{w.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                )}
              </FormField>
              <FormField label="Danh mục">
                {(p) => (
                  <Controller
                    control={control}
                    name="categoryId"
                    render={({ field }) => (
                      <Select
                        value={field.value ? String(field.value) : ""}
                        onValueChange={(v) => field.onChange(v ? Number(v) : null)}
                      >
                        <SelectTrigger {...p}><SelectValue placeholder="Chọn" /></SelectTrigger>
                        <SelectContent>
                          {filteredCats.map((c) => (
                            <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                )}
              </FormField>
            </div>

            <FieldGroup label="Icon">
              <Controller
                control={control}
                name="icon"
                render={({ field }) => <IconPicker options={TEMPLATE_ICONS} value={field.value} onChange={field.onChange} />}
              />
            </FieldGroup>

            <FieldGroup label="Màu">
              <Controller
                control={control}
                name="color"
                render={({ field }) => <ColorPicker options={PICKER_COLORS} value={field.value} onChange={field.onChange} />}
              />
            </FieldGroup>

            <Controller
              control={control}
              name="isPinned"
              render={({ field }) => (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={field.value}
                    onChange={(e) => field.onChange(e.target.checked)}
                    className="size-4 rounded border-input"
                  />
                  <span className="text-sm">Ghim mẫu này lên đầu</span>
                </label>
              )}
            />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Hủy</Button>
              <Button type="submit" loading={isSubmitting}>{editing ? "Cập nhật" : "Tạo"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Xóa mẫu?"
        loading={delLoading}
        onConfirm={handleDelete}
      />
    </div>
  );
}
