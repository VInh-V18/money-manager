/**
 * Hop thoai xem vi nguoi khac chia se cho minh (mo tu trang Vi): so du, 50 giao dich gan nhat (ai ghi);
 * quyen "editor" duoc them / sua giao dich (mo TransactionFormDialog o che do vi chia se), "viewer" chi xem.
 */

import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { TransactionFormDialog } from "@/components/transaction/TransactionFormDialog";
import { walletService } from "@/services/walletService";
import { onTransactionsChanged } from "@/lib/realtime";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import type { SharedWallet, Transaction } from "@/types";
import { toastError } from "@/lib/notify";

/** Thanh vien xem (va ghi, neu la editor) giao dich trong vi duoc chia se */
export function SharedWalletDialog({ wallet, onClose }: { wallet: SharedWallet | null; onClose: () => void }) {
  const [items, setItems] = useState<Transaction[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);

  const load = useCallback(async () => {
    if (!wallet) return;
    try {
      setItems((await walletService.history(wallet.id, 1, 50)).items);
    } catch (err) {
      toastError(err);
    }
  }, [wallet]);

  useEffect(() => {
    void load();
  }, [load]);
  // Co giao dich moi / sua / xoa (o tab nay hoac thiet bi khac qua socket) -> tai lai; ham tra ve se go listener
  useEffect(() => onTransactionsChanged(() => void load()), [load]);

  const canEdit = wallet?.sharedRole === "editor";

  return (
    <>
      {/* An hop thoai nay trong luc mo form giao dich (tranh 2 dialog chong nhau) */}
      <Dialog open={!!wallet && !formOpen} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{wallet?.name}</DialogTitle>
            <DialogDescription>
              Ví của {wallet?.owner?.displayName || "người khác"} · {canEdit ? "bạn được ghi chép" : "bạn chỉ được xem"} · số dư{" "}
              {formatCurrency(wallet?.balance, wallet?.currency)}
            </DialogDescription>
          </DialogHeader>
          {canEdit && (
            <Button
              className="self-start"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="size-4" /> Thêm giao dịch vào ví chung
            </Button>
          )}
          <ul className="max-h-[55vh] divide-y overflow-y-auto">
            {items.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">Chưa có giao dịch</li>}
            {items.map((tx) => (
              <li key={tx.id}>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => {
                    setEditing(tx);
                    setFormOpen(true);
                  }}
                  className="flex w-full items-center justify-between gap-3 py-2 text-left disabled:cursor-default"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{tx.description || tx.Category?.name || "Giao dịch"}</div>
                    <div className="text-xs text-muted-foreground">
                      {formatDate(tx.transactionDate)}
                      {tx.Category?.name ? ` · ${tx.Category.name}` : ""} · {tx.createdBy?.displayName || wallet?.owner?.displayName || "Chủ ví"}
                    </div>
                  </div>
                  <span className={cn("shrink-0 font-semibold", tx.type === "income" ? "text-emerald-600" : "text-red-600")}>
                    {tx.type === "income" ? "+" : "-"}
                    {formatCurrency(tx.amount, wallet?.currency)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
      {wallet && (
        <TransactionFormDialog
          open={formOpen}
          onClose={() => setFormOpen(false)}
          transaction={editing}
          sharedWallet={wallet}
          onSaved={() => void load()}
        />
      )}
    </>
  );
}
