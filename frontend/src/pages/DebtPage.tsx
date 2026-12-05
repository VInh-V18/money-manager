/**
 * Trang No (/debts), 2 tab: minh no nguoi khac / nguoi khac no minh. Ghi khoan no (lai suat don / kep tuy chon,
 * han tra), tra / thu tung phan (chon vi thi tao giao dich tru / cong tien, khong chon thi chi ghi so da tra),
 * ma VietQR de nguoi no chuyen tra (tab "no minh"), chia hoa don nhom (moi nguoi = 1 khoan cho vay).
 */

import { useEffect, useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, Pencil, Trash2, Users, CheckCircle2, AlertCircle, HandCoins, QrCode, Split } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/avatar";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/progress";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { CurrencyInput } from "@/components/common/CurrencyInput";
import { debtService } from "@/services/moduleServices";
import { walletService } from "@/services/walletService";
import { vietQrService, type BillSplit, type VietQr } from "@/services/vietQrService";
import { QrDialog } from "@/components/vietqr/QrDialog";
import { BillSplitDialog } from "@/components/vietqr/BillSplitDialog";
import { BillSplitList } from "@/components/vietqr/BillSplitList";
import { formatCurrency, formatDate, toISODate } from "@/lib/utils";
import type { Debt, Wallet } from "@/types";
import { FormField } from "@/components/common/FormField";
import { toastError } from "@/lib/notify";

/** Du lieu form khoan no; lai suat chi dung khi chon kieu lai khac "none" */
const schema = z.object({
  type: z.enum(["owed_by_me", "owed_to_me"]),
  personName: z.string().min(1),
  personPhone: z.string().optional(),
  amount: z.number().positive(),
  borrowedDate: z.string(),
  dueDate: z.string().optional(),
  interestRate: z.number().min(0).max(1000).optional(),
  interestType: z.enum(["none", "simple", "compound"]).default("none"),
  note: z.string().optional(),
});
type FormInput = z.input<typeof schema>;

export default function DebtPage() {
  const [items, setItems] = useState<Debt[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"owed_by_me" | "owed_to_me">("owed_by_me");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Debt | null>(null);
  const [deleting, setDeleting] = useState<Debt | null>(null);
  const [delLoading, setDelLoading] = useState(false);

  // pay debt modal
  // Hop thoai tra / thu no: khoan dang tra, so tien, vi (null = khong cap nhat vi), ngay
  const [payingDebt, setPayingDebt] = useState<Debt | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payWalletId, setPayWalletId] = useState<number | null>(null);
  const [payDate, setPayDate] = useState(toISODate(new Date()));
  const [paying, setPaying] = useState(false);

  // VietQR + chia tien
  const [splits, setSplits] = useState<BillSplit[]>([]);
  const [splitOpen, setSplitOpen] = useState(false);
  const [qr, setQr] = useState<{ data: VietQr; name: string } | null>(null);
  const [qrLoading, setQrLoading] = useState<number | null>(null);

  const { register, handleSubmit, reset, control, watch, formState: { errors, isSubmitting } } = useForm<FormInput>({
    resolver: zodResolver(schema),
    defaultValues: {
      type: "owed_by_me",
      personName: "",
      personPhone: "",
      amount: 0,
      borrowedDate: toISODate(new Date()),
      dueDate: "",
      interestRate: undefined,
      interestType: "none" as const,
      note: "",
    },
  });

  // Kieu lai dang chon: "none" thi an o lai suat
  const watchedInterestType = watch("interestType");

  // Tai cac khoan no + cac lan chia hoa don (loi phan chia tien khong chan danh sach no)
  const load = async () => {
    setLoading(true);
    try {
      const [debts, splitList] = await Promise.all([debtService.list(), vietQrService.splits().catch(() => [] as BillSplit[])]);
      setItems(debts);
      setSplits(splitList);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
    walletService.list().then((w) => setWallets(w.wallets)).catch(() => {});
  }, []);

  // Tao ma VietQR cho so tien con lai cua khoan no
  const showDebtQr = async (d: Debt) => {
    setQrLoading(d.id);
    try {
      setQr({ data: await vietQrService.debtQr(d.id), name: d.personName });
    } catch (err) {
      toastError(err);
    } finally {
      setQrLoading(null);
    }
  };

  // Mo form: d = null -> tao moi theo tab dang xem; co d -> sua
  const openForm = (d: Debt | null) => {
    setEditing(d);
    if (d) {
      reset({
        type: d.type,
        personName: d.personName,
        personPhone: d.personPhone || "",
        amount: Number(d.amount),
        borrowedDate: d.borrowedDate,
        dueDate: d.dueDate || "",
        interestRate: d.interestRate != null ? Number(d.interestRate) : undefined,
        interestType: d.interestType || "none",
        note: d.note || "",
      });
    } else {
      reset({
        type: tab,
        personName: "",
        personPhone: "",
        amount: 0,
        borrowedDate: toISODate(new Date()),
        dueDate: "",
        interestRate: undefined,
        interestType: "none",
        note: "",
      });
    }
    setFormOpen(true);
  };

  const onSubmit = async (data: FormInput) => {
    try {
      const interestType = data.interestType || "none";
      const payload = {
        ...data,
        interestType,
        dueDate: data.dueDate || null,
        // Khong tinh lai -> xoa lai suat
        interestRate: interestType === "none" ? null : (data.interestRate ?? null),
      };
      if (editing) {
        await debtService.update(editing.id, payload);
        toast.success("Đã cập nhật");
      } else {
        await debtService.create(payload);
        toast.success("Đã ghi nhận khoản nợ");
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
      await debtService.remove(deleting.id);
      toast.success("Đã xoá");
      setDeleting(null);
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setDelLoading(false);
    }
  };

  // Ghi 1 lan tra / thu no; du so tien thi khoan no chuyen "da tra"
  const handlePay = async () => {
    if (!payingDebt || payAmount <= 0) return;
    setPaying(true);
    try {
      await debtService.pay(payingDebt.id, {
        amount: payAmount,
        walletId: payWalletId,
        payDate,
      });
      toast.success("Đã ghi nhận thanh toán");
      setPayingDebt(null);
      setPayAmount(0);
      setPayWalletId(null);
      load();
    } catch (err) {
      toastError(err);
    } finally {
      setPaying(false);
    }
  };

  // Khoan no cua tab dang chon
  const filtered = items.filter((d) => d.type === tab);

  return (
    <div>
      <PageHeader
        title="Nợ"
        description="Theo dõi tiền vay và cho vay"
        action={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setSplitOpen(true)}>
              <Split className="size-4" /> Chia hoá đơn
            </Button>
            <Button onClick={() => openForm(null)}><Plus className="size-4" /> Thêm</Button>
          </div>
        }
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as "owed_by_me" | "owed_to_me")}>
        <TabsList>
          <TabsTrigger value="owed_by_me">Tôi đi vay</TabsTrigger>
          <TabsTrigger value="owed_to_me">Người khác nợ tôi</TabsTrigger>
        </TabsList>

        <TabsContent value={tab}>
          {loading ? (
            <Card><CardContent className="p-8">Đang tải...</CardContent></Card>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={Users}
              title={tab === "owed_by_me" ? "Bạn không nợ ai cả 🎉" : "Chưa có ai nợ bạn"}
              action={<Button onClick={() => openForm(null)}><Plus className="size-4" /> Thêm</Button>}
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filtered.map((d) => {
                const hasInterest = d.interestType && d.interestType !== "none" && Number(d.interestRate) > 0;
                const total = hasInterest ? (d.totalWithInterest ?? Number(d.amount)) : Number(d.amount);
                const remaining = hasInterest
                  ? (d.remainingWithInterest ?? Math.max(0, total - Number(d.paidAmount)))
                  : (d.remaining ?? Number(d.amount) - Number(d.paidAmount));
                const progress = total > 0 ? (Number(d.paidAmount) / total) * 100 : 0;
                return (
                  <Card key={d.id}>
                    <CardContent className="p-5">
                      <div className="flex items-start justify-between mb-3">
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-lg">{d.personName}</h3>
                          <div className="flex flex-wrap gap-2 mt-1">
                            {d.status === "paid" && (
                              <Badge variant="success" className="gap-1">
                                <CheckCircle2 className="size-3" /> Đã trả xong
                              </Badge>
                            )}
                            {d.status === "overdue" && (
                              <Badge variant="destructive" className="gap-1">
                                <AlertCircle className="size-3" /> Quá hạn
                              </Badge>
                            )}
                            {hasInterest && (
                              <Badge variant="outline" className="text-xs">
                                Lãi {d.interestType === "compound" ? "kép" : "đơn"} {Number(d.interestRate)}%/năm
                              </Badge>
                            )}
                            {d.dueDate && (
                              <Badge variant="outline" className="text-xs">
                                Hạn: {formatDate(d.dueDate)}
                              </Badge>
                            )}
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <Button size="icon-sm" variant="ghost" onClick={() => openForm(d)} aria-label={`Sửa khoản nợ ${d.personName}`}>
                            <Pencil className="size-4" />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            onClick={() => setDeleting(d)}
                            className="text-destructive"
                            aria-label={`Xoá khoản nợ ${d.personName}`}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </div>

                      <div className="flex items-baseline justify-between mb-2">
                        <span className="text-xl font-bold">{formatCurrency(d.paidAmount)}</span>
                        <span className="text-sm text-muted-foreground">
                          / {formatCurrency(total)}
                        </span>
                      </div>
                      <Progress value={progress} indicatorClassName={d.status === "paid" ? "bg-success" : ""} />
                      <div className="flex items-center justify-between mt-2">
                        <p className="text-sm text-muted-foreground">
                          Còn lại: <span className="font-semibold text-foreground">{formatCurrency(remaining)}</span>
                        </p>
                        {hasInterest && (d.interest ?? 0) > 0 && (
                          <p className="text-xs text-warning">
                            Lãi: +{formatCurrency(d.interest ?? 0)}
                          </p>
                        )}
                      </div>

                      {d.status !== "paid" && d.type === "owed_to_me" && (
                        <Button
                          variant="secondary"
                          size="sm"
                          className="w-full mt-3"
                          loading={qrLoading === d.id}
                          onClick={() => showDebtQr(d)}
                        >
                          <QrCode className="size-4" /> Mã QR để {d.personName} chuyển trả
                        </Button>
                      )}
                      {d.status !== "paid" && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-full mt-3"
                          onClick={() => {
                            setPayingDebt(d);
                            setPayAmount(remaining);
                            setPayWalletId(null);
                            setPayDate(toISODate(new Date()));
                          }}
                        >
                          <HandCoins className="size-4" />
                          {d.type === "owed_by_me" ? "Trả nợ" : "Người ta đã trả"}
                        </Button>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <BillSplitList splits={splits} onChanged={load} />
      <BillSplitDialog
        open={splitOpen}
        onOpenChange={setSplitOpen}
        onCreated={() => {
          setTab("owed_to_me");
          load();
        }}
      />
      <QrDialog qr={qr?.data ?? null} title={qr ? `${qr.name} chuyển trả` : undefined} onClose={() => setQr(null)} />

      {/* Form */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Sửa nợ" : "Thêm khoản nợ"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <FormField label="Loại">
              {(p) => (
                <Controller
                  control={control}
                  name="type"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger {...p}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="owed_by_me">Tôi đi vay (nợ người khác)</SelectItem>
                        <SelectItem value="owed_to_me">Người khác nợ tôi</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              )}
            </FormField>

            <div className="grid grid-cols-2 gap-3">
              <FormField label="Người" error={errors.personName?.message}>
                <Input {...register("personName")} placeholder="Tên" />
              </FormField>
              <FormField label="SĐT (tuỳ chọn)">
                <Input {...register("personPhone")} />
              </FormField>
            </div>

            <FormField label="Số tiền" error={errors.amount?.message}>
              {(p) => (
                <Controller
                  control={control}
                  name="amount"
                  render={({ field }) => <CurrencyInput {...p} value={field.value} onChange={field.onChange} />}
                />
              )}
            </FormField>

            <div className="grid grid-cols-2 gap-3">
              <FormField label="Ngày vay">
                <Input type="date" {...register("borrowedDate")} />
              </FormField>
              <FormField label="Hạn trả (tuỳ chọn)">
                <Input type="date" {...register("dueDate")} />
              </FormField>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <FormField label="Loại lãi">
                {(p) => (
                  <Controller
                    control={control}
                    name="interestType"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger {...p}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Không lãi</SelectItem>
                          <SelectItem value="simple">Lãi đơn</SelectItem>
                          <SelectItem value="compound">Lãi kép</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                )}
              </FormField>
              <FormField label="Lãi suất (%/năm)" error={errors.interestRate?.message}>
                <Input
                  type="number"
                  step="0.01"
                  min={0}
                  max={1000}
                  placeholder="0"
                  {...register("interestRate", { valueAsNumber: true })}
                  disabled={watchedInterestType === "none"}
                />
              </FormField>
            </div>

            <FormField label="Ghi chú">
              <Textarea {...register("note")} rows={2} />
            </FormField>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Hủy</Button>
              <Button type="submit" loading={isSubmitting}>{editing ? "Cập nhật" : "Tạo"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Pay debt */}
      <Dialog open={!!payingDebt} onOpenChange={(o) => !o && setPayingDebt(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {payingDebt?.type === "owed_by_me" ? "Trả nợ" : "Nhận tiền"} cho "{payingDebt?.personName}"
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <FormField label="Số tiền">
              <CurrencyInput value={payAmount} onChange={setPayAmount} className="text-xl h-12" />
            </FormField>
            <div className="space-y-2">
              <Label htmlFor="debt-page-1">Ví ({payingDebt?.type === "owed_by_me" ? "trừ" : "cộng"} tiền)</Label>
              <Select
                value={payWalletId ? String(payWalletId) : "none"}
                onValueChange={(v) => setPayWalletId(v === "none" ? null : Number(v))}
              >
                <SelectTrigger id="debt-page-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Không cập nhật ví</SelectItem>
                  {wallets.map((w) => (
                    <SelectItem key={w.id} value={String(w.id)}>{w.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Chọn ví → tự động tạo giao dịch tương ứng
              </p>
            </div>
            <FormField label="Ngày">
              <Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
            </FormField>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayingDebt(null)}>Hủy</Button>
            <Button onClick={handlePay} loading={paying} disabled={payAmount <= 0}>
              Xác nhận
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Xóa khoản nợ?"
        loading={delLoading}
        onConfirm={handleDelete}
      />
    </div>
  );
}
