/**
 * Hop thoai tao / sua vi (trang Vi): ten, loai tien, loai vi, so du ban dau, mau, ghi chu, nguong canh bao so du thap.
 * Sua vi: khong doi duoc so du (so du tinh tu giao dich); chi doi duoc loai tien khi vi chua co giao dich (backend kiem tra).
 */

import { useEffect, useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CurrencyInput } from "@/components/common/CurrencyInput";
import { walletService } from "@/services/walletService";
import { currencyService, type CurrencyInfo } from "@/services/currencyService";
import { useAuthStore } from "@/stores/useAuthStore";
import type { Wallet, WalletType } from "@/types";
import { DEFAULT_COLOR, PICKER_COLORS, WALLET_ICONS } from "@/lib/palettes";
import { ColorPicker } from "@/components/common/Pickers";
import { FieldGroup, FormField } from "@/components/common/FormField";
import { toastError } from "@/lib/notify";

const schema = z.object({
  name: z.string().min(1, "Vui lòng nhập tên ví"),
  type: z.enum(["cash", "bank", "ewallet", "saving", "investment", "other"]),
  initialBalance: z.number().min(0, "Số dư không thể âm"),
  currency: z.string().length(3),
  lowBalanceThreshold: z.number().min(0).nullable().optional(),
  color: z.string(),
  icon: z.string(),
  note: z.string().optional(),
});
type FormData = z.infer<typeof schema>;

/** Nhan tieng Viet cua loai vi */
const TYPE_LABELS: Record<WalletType, string> = {
  cash: "Tiền mặt",
  bank: "Ngân hàng",
  ewallet: "Ví điện tử",
  saving: "Tiết kiệm",
  investment: "Đầu tư",
  other: "Khác",
};


interface Props {
  open: boolean;
  onClose: () => void;
  wallet?: Wallet | null;
  onSaved: () => void;
}

export function WalletFormDialog({ open, onClose, wallet, onSaved }: Props) {
  const isEdit = !!wallet;
  // Tien te chinh cua nguoi dung: loai tien mac dinh cho vi moi
  const baseCurrency = useAuthStore((state) => state.user?.baseCurrency) || "VND";
  const [currencies, setCurrencies] = useState<CurrencyInfo[]>([]);
  // Danh sach loai tien (cache 5 phut trong currencyService)
  useEffect(() => {
    if (!open) return;
    currencyService
      .list()
      .then((data) => setCurrencies(data.items))
      .catch(() => setCurrencies([]));
  }, [open]);
  const { register, handleSubmit, reset, control, watch, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: "",
      type: "cash",
      initialBalance: 0,
      currency: baseCurrency,
      lowBalanceThreshold: null,
      color: DEFAULT_COLOR,
      icon: WALLET_ICONS[0],
      note: "",
    },
  });
  const selectedCurrency = watch("currency");
  // So chu so thap phan cua loai tien dang chon (dung cho o so du ban dau)
  const decimals = currencies.find((c) => c.code === selectedCurrency)?.decimals ?? (selectedCurrency === "VND" ? 0 : 2);

  // Dien form: sua -> tu vi dang sua; tao moi -> gia tri mac dinh
  useEffect(() => {
    if (wallet) {
      reset({
        name: wallet.name,
        type: wallet.type,
        initialBalance: Number(wallet.initialBalance),
        currency: wallet.currency || "VND",
        lowBalanceThreshold: wallet.lowBalanceThreshold === null ? null : Number(wallet.lowBalanceThreshold),
        color: wallet.color,
        icon: wallet.icon,
        note: wallet.note || "",
      });
    } else {
      reset({ name: "", type: "cash", initialBalance: 0, currency: baseCurrency, lowBalanceThreshold: null, color: DEFAULT_COLOR, icon: WALLET_ICONS[0], note: "" });
    }
  }, [wallet, reset, open, baseCurrency]);

  const onSubmit = async (data: FormData) => {
    try {
      if (isEdit) {
        // khi edit, khong update initialBalance/balance qua API
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { initialBalance, ...rest } = data;
        await walletService.update(wallet!.id, rest);
        toast.success("Đã cập nhật ví");
      } else {
        await walletService.create(data);
        toast.success("Đã tạo ví mới");
      }
      onSaved();
      onClose();
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Sửa ví" : "Tạo ví mới"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <FormField label="Tên ví" error={errors.name?.message}>
            <Input {...register("name")} placeholder="VD: Ví tiền mặt, Vietcombank..." />
          </FormField>

          <div className="space-y-2">
            <Label>Loại tiền</Label>
            <Controller
              control={control}
              name="currency"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger aria-label="Loại tiền">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(currencies.length ? currencies : [{ code: "VND", name: "Việt Nam Đồng" } as CurrencyInfo]).map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.code} — {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {isEdit && (
              <p className="text-xs text-muted-foreground">Chỉ đổi được loại tiền khi ví chưa có giao dịch.</p>
            )}
            {selectedCurrency !== baseCurrency && (
              <p className="text-xs text-muted-foreground">
                Số dư sẽ được quy đổi sang {baseCurrency} theo tỷ giá khi tính tổng và báo cáo.
              </p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Loại ví">
              {(p) => (
                <Controller
                  control={control}
                  name="type"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger {...p}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(TYPE_LABELS).map(([k, v]) => (
                          <SelectItem key={k} value={k}>{v}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              )}
            </FormField>
            <div className="space-y-2">
              <Label htmlFor="wallet-initial-balance">Số dư ban đầu</Label>
              <Controller
                control={control}
                name="initialBalance"
                render={({ field }) => (
                  <CurrencyInput
                    id="wallet-initial-balance"
                    value={field.value}
                    onChange={field.onChange}
                    disabled={isEdit}
                    decimals={decimals}
                    placeholder="0"
                  />
                )}
              />
              {isEdit && (
                <p className="text-xs text-muted-foreground">
                  Số dư hiện tại được tính từ giao dịch, không sửa trực tiếp
                </p>
              )}
            </div>
          </div>

          <FieldGroup label="Màu">
            <Controller
              control={control}
              name="color"
              // Mau vi (icon giu mac dinh / gia tri cu)
              render={({ field }) => <ColorPicker options={PICKER_COLORS} value={field.value} onChange={field.onChange} />}
            />
          </FieldGroup>

          <FormField label="Ghi chú">
            <Textarea {...register("note")} placeholder="Tùy chọn" rows={2} />
          </FormField>

          <FormField label="Ngưỡng cảnh báo số dư thấp" hint="Để 0 nếu không muốn nhận cảnh báo số dư thấp cho ví này.">
            {(p) => (
              <Controller
                control={control}
                name="lowBalanceThreshold"
                render={({ field }) => (
                  // 0 = khong canh bao (luu null)
                  <CurrencyInput {...p} value={field.value || 0} onChange={(value) => field.onChange(value > 0 ? value : null)} placeholder="0" />
                )}
              />
            )}
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Hủy</Button>
            <Button type="submit" loading={isSubmitting}>
              {isEdit ? "Cập nhật" : "Tạo ví"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
