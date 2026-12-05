/**
 * Bang loc trong trang Giao dich: bo loc da luu tren may (chon nhanh / xoa), loai, vi, danh muc, khoang ngay,
 * tag, co / khong co anh hoa don. Chi hien thi; state bo loc va viec luu nam o TransactionPage (useSavedFilters).
 */

import { useId } from "react";
import { Bookmark, Save, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormField } from "@/components/common/FormField";
import type { SavedFilter } from "@/hooks/useSavedFilters";
import type { ListTxQuery } from "@/services/transactionService";
import type { Category, Wallet } from "@/types";

interface Props {
  filter: ListTxQuery;
  wallets: Wallet[];
  categories: Category[];
  savedFilters: SavedFilter<ListTxQuery>[];
  onChange: (patch: Partial<ListTxQuery>) => void;
  onClear: () => void;
  onSaveCurrent: () => void;
  onApplySaved: (id: string) => void;
  onRemoveSaved: (id: string) => void;
}

/** Bang loc giao dich: bo loc da luu + loai / vi / danh muc / ngay / tag / hoa don */
export function TransactionFilterPanel({
  filter,
  wallets,
  categories,
  savedFilters,
  onChange,
  onClear,
  onSaveCurrent,
  onApplySaved,
  onRemoveSaved,
}: Props) {
  // Tien to id rieng cho tung o -> nhan (label) tro dung o, ke ca khi co 2 bang loc tren trang
  const id = useId();

  return (
    <Card className="mb-4">
      <CardContent className="p-4">
        <div className="mb-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div className="space-y-2">
            <Label htmlFor={`${id}-saved`}>Bộ lọc đã lưu</Label>
            {/* value rong: o nay chi de chon nhanh, chon xong van hien placeholder */}
            <Select value="" onValueChange={onApplySaved}>
              <SelectTrigger id={`${id}-saved`}>
                <SelectValue placeholder={savedFilters.length ? "Chọn bộ lọc nhanh" : "Chưa có bộ lọc đã lưu"} />
              </SelectTrigger>
              <SelectContent>
                {savedFilters.map((item) => (
                  <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button variant="outline" onClick={onSaveCurrent} className="w-full lg:w-auto">
            <Save className="size-4" /> Lưu bộ lọc
          </Button>
        </div>

        {savedFilters.length > 0 && (
          <div className="mb-4 flex flex-wrap gap-2">
            {savedFilters.map((item) => (
              <div key={item.id} className="inline-flex overflow-hidden rounded-md border bg-secondary text-secondary-foreground">
                <button
                  type="button"
                  onClick={() => onApplySaved(item.id)}
                  className="inline-flex min-h-8 items-center gap-1 px-3 text-sm font-medium hover:bg-secondary/80"
                >
                  <Bookmark className="size-3.5" />
                  {item.name}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveSaved(item.id)}
                  className="min-h-8 border-l px-2 text-sm hover:bg-background/60"
                  aria-label={`Xóa bộ lọc ${item.name}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor={`${id}-type`}>Loại</Label>
            <Select
              // "all" = khong loc (Radix Select khong cho gia tri rong) -> doi thanh undefined khi gui len API
              value={filter.type || "all"}
              onValueChange={(v) => onChange({ type: v === "all" ? undefined : v as "income" | "expense" })}
            >
              <SelectTrigger id={`${id}-type`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả</SelectItem>
                <SelectItem value="expense">Chi tiêu</SelectItem>
                <SelectItem value="income">Thu nhập</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor={`${id}-wallet`}>Ví</Label>
            <Select
              value={filter.walletId ? String(filter.walletId) : "all"}
              onValueChange={(v) => onChange({ walletId: v === "all" ? undefined : Number(v) })}
            >
              <SelectTrigger id={`${id}-wallet`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả ví</SelectItem>
                {wallets.map((w) => (
                  <SelectItem key={w.id} value={String(w.id)}>{w.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor={`${id}-category`}>Danh mục</Label>
            <Select
              value={filter.categoryId ? String(filter.categoryId) : "all"}
              onValueChange={(v) => onChange({ categoryId: v === "all" ? undefined : Number(v) })}
            >
              <SelectTrigger id={`${id}-category`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả</SelectItem>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <FormField label="Từ ngày">
            <Input
              type="date"
              value={filter.fromDate || ""}
              onChange={(e) => onChange({ fromDate: e.target.value || undefined })}
            />
          </FormField>
          <FormField label="Đến ngày">
            <Input
              type="date"
              value={filter.toDate || ""}
              onChange={(e) => onChange({ toDate: e.target.value || undefined })}
            />
          </FormField>

          <FormField label="Tag">
            <Input
              value={filter.tag || ""}
              onChange={(e) => onChange({ tag: e.target.value.trim() || undefined })}
              placeholder="VD: di_choi"
            />
          </FormField>

          <div className="space-y-2">
            <Label htmlFor={`${id}-receipt`}>Hóa đơn</Label>
            <Select
              value={filter.hasReceipt === undefined ? "all" : filter.hasReceipt ? "yes" : "no"}
              onValueChange={(v) => onChange({ hasReceipt: v === "all" ? undefined : v === "yes" })}
            >
              <SelectTrigger id={`${id}-receipt`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả</SelectItem>
                <SelectItem value="yes">Có hóa đơn</SelectItem>
                <SelectItem value="no">Không có hóa đơn</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-end">
            <Button variant="outline" onClick={onClear} className="w-full">
              <X className="size-4" /> Xóa bộ lọc
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
