/** Doi tien te chinh trong Cai dat. Can xac nhan vi backend quy doi lai moi giao dich theo ty gia ngay giao dich. */

import { useEffect, useState } from "react";
import { Coins } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { currencyService, type CurrencyList } from "@/services/currencyService";
import { notifyWalletsChanged } from "@/lib/realtime";
import { useAuthStore } from "@/stores/useAuthStore";
import { toastError } from "@/lib/notify";

/** Chon tien te chinh: tong so du, bao cao, ngan sach duoc quy doi ve tien nay */
export function BaseCurrencyCard() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [list, setList] = useState<CurrencyList | null>(null);
  const [selected, setSelected] = useState(user?.baseCurrency || "VND");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    currencyService
      // true = bo qua cache de lay ty gia moi nhat
      .list(true)
      .then((data) => {
        setList(data);
        setSelected(data.baseCurrency);
      })
      .catch(() => setList(null));
  }, []);

  // Tien te chinh dang dung (nut "Doi" chi bat khi chon tien khac)
  const current = list?.baseCurrency || user?.baseCurrency || "VND";

  // Doi tien te chinh -> cap nhat ho so trong store, tai lai ty gia
  const apply = async () => {
    setSaving(true);
    try {
      const result = await currencyService.setBase(selected);
      if (user) setUser({ ...user, baseCurrency: result.baseCurrency });
      setList(await currencyService.list(true));
      // Bao cac trang dang mo tai lai so du / tong tien (da quy doi theo tien moi)
      notifyWalletsChanged({ action: "update" });
      toast.success(result.message);
      setConfirming(false);
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Coins className="size-5" /> Tiền tệ chính
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Tổng số dư, báo cáo và ngân sách được quy đổi về tiền tệ này. Ví ngoại tệ vẫn giữ số dư theo tiền của ví.
        </p>
        <div className="flex gap-2">
          <Select value={selected} onValueChange={setSelected}>
            <SelectTrigger aria-label="Tiền tệ chính" className="flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(list?.items || [{ code: "VND", name: "Việt Nam Đồng" }]).map((c) => (
                <SelectItem key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" disabled={selected === current} onClick={() => setConfirming(true)}>
            Đổi
          </Button>
        </div>
        {list?.ratesAsOf && (
          <p className="text-xs text-muted-foreground">Tỷ giá cập nhật ngày {list.ratesAsOf}.</p>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Đổi tiền tệ chính sang ${selected}?`}
        description="Mọi giao dịch sẽ được quy đổi lại theo tỷ giá tại ngày giao dịch. Ngân sách và mục tiêu đang đặt theo số tiền cũ sẽ không tự đổi."
        loading={saving}
        onConfirm={apply}
      />
    </Card>
  );
}
