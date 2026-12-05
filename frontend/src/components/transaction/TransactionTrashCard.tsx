/**
 * Thung rac giao dich (mo tu trang Giao dich): 20 giao dich da xoa gan nhat, khoi phuc tung cai
 * (backend cong / tru lai so du vi ngay khi khoi phuc).
 */

import { useEffect, useState } from "react";
import { RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/common/EmptyState";
import { transactionService } from "@/services/transactionService";
import { toastError } from "@/lib/notify";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { Transaction } from "@/types";

/** Thung rac giao dich: xem va khoi phuc (so du vi tinh lai ngay) */
export function TransactionTrashCard({ onClose, onRestored }: { onClose: () => void; onRestored: () => void | Promise<void> }) {
  const [trashItems, setTrashItems] = useState<Transaction[]>([]);
  const [trashLoading, setTrashLoading] = useState(true);

  const loadTrash = async () => {
    setTrashLoading(true);
    try {
      const data = await transactionService.trash(1, 20);
      setTrashItems(data.items);
    } catch (err) {
      toastError(err);
    } finally {
      setTrashLoading(false);
    }
  };

  useEffect(() => {
    void loadTrash();
  }, []);

  const restoreTransaction = async (id: number) => {
    try {
      await transactionService.restore(id);
      toast.success("Đã khôi phục giao dịch");
      // Tai lai ca danh sach giao dich cua trang cha va thung rac
      await Promise.all([onRestored(), loadTrash()]);
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <Card className="mb-4">
      <CardContent className="p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <p className="font-semibold">Thùng rác giao dịch</p>
            <p className="text-sm text-muted-foreground">Khôi phục giao dịch sẽ tính lại số dư ví ngay.</p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Đóng thùng rác">
            <X className="size-4" />
          </Button>
        </div>
        {trashLoading ? (
          <p className="text-sm text-muted-foreground">Đang tải thùng rác...</p>
        ) : trashItems.length === 0 ? (
          <EmptyState title="Thùng rác trống" />
        ) : (
          <div className="space-y-2">
            {trashItems.map((tx) => (
              <div key={tx.id} className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate font-medium">{tx.description || tx.Category?.name || "(không mô tả)"}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(tx.transactionDate)} · Xóa lúc {tx.deletedAt ? formatDate(tx.deletedAt) : "không rõ"}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <span className={tx.type === "income" ? "font-semibold text-income" : "font-semibold text-expense"}>
                    {formatCurrency(tx.amount, tx.Wallet?.currency)}
                  </span>
                  <Button size="sm" variant="outline" onClick={() => restoreTransaction(tx.id)}>
                    <RotateCcw className="size-4" /> Khôi phục
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
