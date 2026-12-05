import { useEffect, useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { ScanLine } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CurrencyInput } from "@/components/common/CurrencyInput";
import { transactionService } from "@/services/transactionService";
import { aiService } from "@/services/aiService";
import { categoryRuleService } from "@/services/categoryRuleService";
import { walletService, categoryService } from "@/services/walletService";
import { getErrorMessage } from "@/lib/axios";
import { fetchAssetObjectUrl, isPrivateAsset } from "@/lib/assets";
import { toISODate, currencyDecimals } from "@/lib/utils";
import type { Transaction, Wallet, Category, SharedWallet } from "@/types";

const schema = z.object({
  type: z.enum(["income", "expense"]),
  walletId: z.number().int().positive("Chọn ví"),
  categoryId: z.number().int().positive().nullable().optional(),
  amount: z.number().positive("Số tiền phải > 0"),
  description: z.string().optional(),
  note: z.string().optional(),
  tags: z.string().optional(),
  transactionDate: z.string(),
  transactionTime: z.string().nullable().optional(),
  receiptUrl: z.string().nullable().optional(),
});
type FormData = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onClose: () => void;
  transaction?: Transaction | null;
  onSaved: () => void;
  /** Ghi vao vi duoc chia se: chi vi nay, danh muc lay theo chu vi */
  sharedWallet?: SharedWallet | null;
  /** Dien san khi tao moi (vd ban nhap tu giong noi / hoa don) */
  prefill?: Partial<Transaction> | null;
}

export function TransactionFormDialog({ open, onClose, transaction, onSaved, sharedWallet = null, prefill = null }: Props) {
  const isEdit = !!transaction;
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | undefined>();
  const [classifying, setClassifying] = useState(false);
  const [ruleHint, setRuleHint] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const { register, handleSubmit, reset, control, watch, setValue, getValues, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      type: "expense",
      walletId: 0,
      categoryId: null,
      amount: 0,
      description: "",
      note: "",
      tags: "",
      transactionDate: toISODate(new Date()),
      transactionTime: null,
      receiptUrl: null,
    },
  });

  const descriptionField = register("description");
  const txType = watch("type");
  const selectedWalletId = watch("walletId");
  const walletCurrency = wallets.find((w) => w.id === selectedWalletId)?.currency || "VND";
  const description = watch("description");

  useEffect(() => {
    if (!open) return;
    if (sharedWallet) {
      setWallets([sharedWallet]);
      walletService
        .categoriesOf(sharedWallet.id)
        .then(setCategories)
        .catch((e) => toast.error(getErrorMessage(e)));
      return;
    }
    Promise.all([walletService.list(), categoryService.list()])
      .then(([w, c]) => {
        setWallets(w.wallets.filter((x) => x.isActive));
        setCategories(c);
      })
      .catch((e) => toast.error(getErrorMessage(e)));
  }, [open, sharedWallet]);

  useEffect(() => {
    setRuleHint(null);
    if (transaction) {
      reset({
        type: transaction.type,
        walletId: transaction.walletId,
        categoryId: transaction.categoryId,
        amount: Number(transaction.amount),
        description: transaction.description || "",
        note: transaction.note || "",
        tags: Array.isArray(transaction.metadata?.tags) ? transaction.metadata.tags.join(", ") : "",
        transactionDate: transaction.transactionDate,
        transactionTime: transaction.transactionTime?.slice(0, 5) || null,
        receiptUrl: transaction.receiptUrl || null,
      });
      setReceiptPreview(undefined);
      const receipt = transaction.receiptUrl;
      if (isPrivateAsset(receipt)) {
        fetchAssetObjectUrl(receipt).then(setReceiptPreview).catch(() => setReceiptPreview(undefined));
      } else if (receipt) {
        setReceiptPreview(receipt);
      }
    } else {
      reset({
        type: prefill?.type || "expense",
        walletId: prefill?.walletId || 0,
        categoryId: prefill?.categoryId ?? null,
        amount: prefill?.amount !== undefined ? Number(prefill.amount) : 0,
        description: prefill?.description || "",
        note: prefill?.note || "",
        tags: "",
        transactionDate: prefill?.transactionDate || toISODate(new Date()),
        transactionTime: null,
        receiptUrl: prefill?.receiptUrl || null,
      });
      setReceiptPreview(undefined);
      if (prefill?.receiptUrl && isPrivateAsset(prefill.receiptUrl)) {
        fetchAssetObjectUrl(prefill.receiptUrl).then(setReceiptPreview).catch(() => setReceiptPreview(undefined));
      }
    }
    setReceiptFile(null);
    // khong phu thuoc danh sach vi: vi tai xong sau khi nguoi dung da go so tien
    // thi khong duoc reset form (mat du lieu dang nhap)
  }, [transaction, reset, open, prefill]);

  // chon san vi dau tien khi danh sach vi tai xong (chi khi chua chon)
  useEffect(() => {
    if (!open || transaction || !wallets.length) return;
    if (!getValues("walletId")) setValue("walletId", wallets[0].id);
  }, [open, transaction, wallets, getValues, setValue]);

  const onSubmit = async (data: FormData) => {
    try {
      let receiptUrl = data.receiptUrl || null;
      if (receiptFile) {
        receiptUrl = await transactionService.uploadReceipt(receiptFile);
      }
      const { tags, ...txData } = data;
      const payload = {
        ...txData,
        categoryId: txData.categoryId || null,
        transactionTime: txData.transactionTime || null,
        metadata: {
          ...(transaction?.metadata || {}),
          tags: (tags || "")
            .split(",")
            .map((tag) => tag.trim().replace(/^#/, ""))
            .filter(Boolean),
        },
        receiptUrl,
      };
      if (isEdit) {
        await transactionService.update(transaction!.id, payload);
        toast.success("Đã cập nhật giao dịch");
      } else {
        const created = await transactionService.create(payload);
        if (created.offline) toast.info("Đang mất mạng: đã lưu giao dịch, sẽ tự đồng bộ khi có mạng");
        else toast.success("Đã thêm giao dịch");
      }
      onSaved();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleReceiptChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Chỉ chọn file ảnh hóa đơn");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Ảnh hóa đơn tối đa 5MB");
      return;
    }
    setReceiptFile(file);
    setReceiptPreview(URL.createObjectURL(file));
  };

  const removeReceipt = () => {
    setReceiptFile(null);
    setReceiptPreview(undefined);
    setValue("receiptUrl", null, { shouldDirty: true });
  };

  /** Roi o mo ta ma chua chon danh muc -> thu quy tac tu phan loai (khong goi LLM, khong ghi de lua chon) */
  const suggestFromRules = async () => {
    const text = (getValues("description") || "").trim();
    if (!text || text.length < 2 || getValues("categoryId") || sharedWallet || transaction) return;
    try {
      const match = await categoryRuleService.test({
        description: text,
        type: txType,
        ...(Number(getValues("amount")) > 0 ? { amount: Number(getValues("amount")) } : {}),
        ...(getValues("walletId") ? { walletId: Number(getValues("walletId")) } : {}),
      });
      if (match && !getValues("categoryId") && categories.some((c) => c.id === match.categoryId && c.type === txType)) {
        setValue("categoryId", match.categoryId, { shouldDirty: true });
        setRuleHint(match.source === "user" ? `Theo quy tắc: ${match.category.name}` : `Giống lần trước: ${match.category.name}`);
      }
    } catch {
      // goi y la phu: loi mang khong lam phien nguoi dung
    }
  };

  const classifyCategory = async () => {
    const text = (description || "").trim();
    if (!text) {
      toast.error("Nhập mô tả trước khi dùng AI phân loại");
      return;
    }
    setClassifying(true);
    try {
      const amount = Number(getValues("amount")) || undefined;
      const walletId = Number(getValues("walletId")) || undefined;
      const result = await aiService.classify(text, txType, { amount, walletId });
      setValue("type", result.type, { shouldDirty: true });
      if (result.category?.id) {
        setValue("categoryId", result.category.id, { shouldDirty: true });
        toast.success(`AI chọn danh mục: ${result.category.name}`);
      } else {
        toast.info(result.reason || "AI chưa tìm thấy danh mục phù hợp");
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "AI chưa phân loại được"));
    } finally {
      setClassifying(false);
    }
  };

  const scanReceipt = async () => {
    if (!receiptFile) return;
    setScanning(true);
    try {
      const result = await aiService.scanReceipt(receiptFile);
      setValue("type", result.type, { shouldDirty: true });
      if (result.amount > 0) setValue("amount", result.amount, { shouldDirty: true });
      if (result.description) setValue("description", result.description, { shouldDirty: true });
      if (result.transactionDate) setValue("transactionDate", result.transactionDate, { shouldDirty: true });
      if (result.note) setValue("note", result.note, { shouldDirty: true });
      if (result.categoryName) {
        const match = categories.find(
          (c) => c.type === result.type && c.name.toLowerCase().includes(result.categoryName.toLowerCase().slice(0, 5))
        );
        if (match) setValue("categoryId", match.id, { shouldDirty: true });
      }
      toast.success("AI đã điền thông tin từ hóa đơn");
    } catch (err) {
      toast.error(getErrorMessage(err, "AI chưa đọc được hóa đơn"));
    } finally {
      setScanning(false);
    }
  };

  const filteredCats = categories.filter((c) => c.type === txType);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Sửa giao dịch" : "Thêm giao dịch"}</DialogTitle>
          <DialogDescription>
            Nhập thông tin giao dịch và đính kèm ảnh hóa đơn nếu có.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {/* Tabs Type */}
          <Controller
            control={control}
            name="type"
            render={({ field }) => (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => field.onChange("expense")}
                  className={`py-3 rounded-lg font-medium transition ${
                    field.value === "expense"
                      ? "bg-destructive text-destructive-foreground shadow-sm"
                      : "bg-muted text-muted-foreground hover:bg-muted/80"
                  }`}
                >
                  💸 Chi tiêu
                </button>
                <button
                  type="button"
                  onClick={() => field.onChange("income")}
                  className={`py-3 rounded-lg font-medium transition ${
                    field.value === "income"
                      ? "bg-success text-success-foreground shadow-sm"
                      : "bg-muted text-muted-foreground hover:bg-muted/80"
                  }`}
                >
                  💰 Thu nhập
                </button>
              </div>
            )}
          />

          <div className="space-y-2">
            <Label>Số tiền {walletCurrency !== "VND" && <span className="text-muted-foreground">({walletCurrency})</span>}</Label>
            <Controller
              control={control}
              name="amount"
              render={({ field }) => (
                <CurrencyInput
                  value={field.value}
                  onChange={field.onChange}
                  decimals={currencyDecimals(walletCurrency)}
                  placeholder="0"
                  className="text-2xl font-bold h-14"
                />
              )}
            />
            {errors.amount && <p className="text-xs text-destructive">{errors.amount.message}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Ví</Label>
              <Controller
                control={control}
                name="walletId"
                render={({ field }) => (
                  <Select value={String(field.value || "")} onValueChange={(v) => field.onChange(Number(v))}>
                    <SelectTrigger><SelectValue placeholder="Chọn ví" /></SelectTrigger>
                    <SelectContent>
                      {wallets.map((w) => (
                        <SelectItem key={w.id} value={String(w.id)}>
                          {w.name}
                          {w.currency && w.currency !== "VND" ? ` (${w.currency})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.walletId && <p className="text-xs text-destructive">{errors.walletId.message}</p>}
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label>Danh mục</Label>
                {!sharedWallet && (
                  <Button type="button" variant="ghost" size="sm" onClick={classifyCategory} loading={classifying}>
                    AI phân loại
                  </Button>
                )}
              </div>
              <Controller
                control={control}
                name="categoryId"
                render={({ field }) => (
                  <Select
                    value={field.value ? String(field.value) : ""}
                    onValueChange={(v) => {
                      setRuleHint(null);
                      field.onChange(v ? Number(v) : null);
                    }}
                  >
                    <SelectTrigger><SelectValue placeholder="Chọn danh mục" /></SelectTrigger>
                    <SelectContent>
                      {filteredCats.map((c) => (
                        <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="tx-description">Mô tả</Label>
            <Input
              id="tx-description"
              {...descriptionField}
              onBlur={(e) => {
                descriptionField.onBlur(e);
                suggestFromRules();
              }}
              placeholder="VD: Ăn trưa, đổ xăng..."
            />
            {ruleHint && <p className="text-xs text-muted-foreground" role="status">{ruleHint}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Ngày</Label>
              <Input type="date" {...register("transactionDate")} />
            </div>
            <div className="space-y-2">
              <Label>Giờ</Label>
              <Input type="time" {...register("transactionTime")} />
            </div>
          </div>

          <div className="space-y-2">
            <Label>Ghi chú</Label>
            <Textarea {...register("note")} rows={2} placeholder="Tùy chọn" />
          </div>

          <div className="space-y-2">
            <Label>Tags</Label>
            <Input {...register("tags")} placeholder="VD: di_choi, hoc_tap, gia_dinh" />
          </div>

          <div className="space-y-2">
            <Label>Ảnh hóa đơn</Label>
            <Input type="file" accept="image/*" onChange={handleReceiptChange} />
            {receiptPreview && (
              <div className="space-y-2 overflow-hidden rounded-lg border p-2">
                <img src={receiptPreview} alt="Ảnh hóa đơn" className="max-h-48 w-full object-contain bg-muted" />
                <div className="grid grid-cols-2 gap-2">
                  {receiptFile && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={scanReceipt}
                      loading={scanning}
                      className="w-full"
                    >
                      <ScanLine className="size-3.5" />
                      Scan AI
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={removeReceipt}
                    className={receiptFile ? "w-full" : "col-span-2 w-full"}
                  >
                    Gỡ ảnh
                  </Button>
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Hủy</Button>
            <Button type="submit" loading={isSubmitting}>
              {isEdit ? "Cập nhật" : "Lưu"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
