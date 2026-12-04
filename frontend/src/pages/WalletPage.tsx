import { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, History, Plus, Pencil, Scale, Trash2, Wallet as WalletIcon } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/avatar";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { IconBubble } from "@/components/common/IconBubble";
import { WalletFormDialog } from "@/components/wallet/WalletFormDialog";
import { WalletBalanceHistoryDialog } from "@/components/wallet/WalletBalanceHistoryDialog";
import { WalletTransferDialog } from "@/components/wallet/WalletTransferDialog";
import { WalletReconcileDialog } from "@/components/wallet/WalletReconcileDialog";
import { walletService } from "@/services/walletService";
import { getErrorMessage } from "@/lib/axios";
import { onTransactionsChanged, onWalletsChanged } from "@/lib/realtime";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { Wallet } from "@/types";

const TYPE_LABELS: Record<string, string> = {
  cash: "Tiền mặt",
  bank: "Ngân hàng",
  ewallet: "Ví điện tử",
  saving: "Tiết kiệm",
  investment: "Đầu tư",
  other: "Khác",
};

export default function WalletPage() {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [totalBalance, setTotalBalance] = useState(0);
  const [otherCurrencies, setOtherCurrencies] = useState<Array<[string, number]>>([]);
  const [baseCurrency, setBaseCurrency] = useState("VND");
  const [unconverted, setUnconverted] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [editing, setEditing] = useState<Wallet | null>(null);
  const [historyWallet, setHistoryWallet] = useState<Wallet | null>(null);
  const [reconcileWallet, setReconcileWallet] = useState<Wallet | null>(null);
  const [deleting, setDeleting] = useState<Wallet | null>(null);
  const [delLoading, setDelLoading] = useState(false);

  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!silent) setLoading(true);
    try {
      const { wallets, totalBalance, baseCurrency = "VND", balancesByCurrency = {}, unconverted = [] } = await walletService.list();
      setWallets(wallets);
      setTotalBalance(totalBalance);
      setBaseCurrency(baseCurrency);
      setUnconverted(unconverted);
      // ngoai te: tong da quy doi, hien them so goc de doi chieu
      setOtherCurrencies(Object.entries(balancesByCurrency).filter(([cur]) => cur !== baseCurrency));
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => onTransactionsChanged(() => {
    void load({ silent: true });
  }), [load]);

  useEffect(() => onWalletsChanged(() => {
    void load({ silent: true });
  }), [load]);

  const handleDelete = async () => {
    if (!deleting) return;
    setDelLoading(true);
    try {
      await walletService.remove(deleting.id);
      toast.success("Đã xoá ví");
      setDeleting(null);
      void load({ silent: true });
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setDelLoading(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Ví tiền"
        description={
          `Tổng số dư: ${formatCurrency(totalBalance, baseCurrency)}` +
          (otherCurrencies.length
            ? ` (gồm ${otherCurrencies.map(([cur, amount]) => formatCurrency(amount, cur)).join(", ")} đã quy đổi)`
            : "") +
          (unconverted.length ? ` · chưa có tỷ giá: ${unconverted.join(", ")}` : "")
        }
        action={
          <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
            <Plus className="size-4" /> Thêm ví
          </Button>
        }
      />

      <div className="mb-4 flex justify-end">
        <Button
          variant="outline"
          onClick={() => setTransferOpen(true)}
          disabled={wallets.filter((wallet) => wallet.isActive).length < 2}
          className="w-full sm:w-auto"
        >
          <ArrowRightLeft className="size-4" /> Chuyển tiền giữa ví
        </Button>
      </div>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Card key={i} className="animate-pulse"><CardContent className="h-32" /></Card>
          ))}
        </div>
      ) : wallets.length === 0 ? (
        <EmptyState
          icon={WalletIcon}
          title="Chưa có ví nào"
          description="Tạo ví đầu tiên để bắt đầu theo dõi tiền của bạn"
          action={
            <Button onClick={() => setFormOpen(true)}>
              <Plus className="size-4" /> Tạo ví mới
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {wallets.map((w) => (
            <Card key={w.id} className="card-hover">
              <CardContent className="p-5">
                <div className="flex items-start justify-between mb-3">
                  <IconBubble icon={w.icon} color={w.color} size="lg" />
                  <div className="flex gap-1">
                    {w.isActive && (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        onClick={() => setReconcileWallet(w)}
                        title="Đối soát số dư với thực tế"
                        aria-label={`Đối soát ${w.name}`}
                      >
                        <Scale className="size-4" />
                      </Button>
                    )}
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => setHistoryWallet(w)}
                      title="Xem biến động số dư"
                    >
                      <History className="size-4" />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => { setEditing(w); setFormOpen(true); }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => setDeleting(w)}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
                <h3 className="font-semibold text-lg">{w.name}</h3>
                <Badge variant="secondary" className="mt-1">{TYPE_LABELS[w.type] || w.type}</Badge>
                <p className="text-2xl font-bold mt-3" style={{ color: w.color }}>
                  {formatCurrency(w.balance, w.currency)}
                </p>
                {!w.isActive && (
                  <Badge variant="outline" className="mt-2 text-xs">Không hoạt động</Badge>
                )}
                {w.lastReconciledAt && (
                  <p className="mt-2 text-xs text-muted-foreground">Đối soát lần cuối: {formatDate(w.lastReconciledAt)}</p>
                )}
                {w.lowBalanceThreshold && Number(w.lowBalanceThreshold) > 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Cảnh báo thấp dưới {formatCurrency(w.lowBalanceThreshold)}
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <WalletFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        wallet={editing}
        onSaved={() => load({ silent: true })}
      />

      <WalletTransferDialog
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        wallets={wallets}
        onSaved={() => load({ silent: true })}
      />

      <WalletReconcileDialog
        open={!!reconcileWallet}
        onClose={() => setReconcileWallet(null)}
        wallet={reconcileWallet}
        onSaved={() => load({ silent: true })}
      />

      <WalletBalanceHistoryDialog
        open={!!historyWallet}
        onClose={() => setHistoryWallet(null)}
        wallet={historyWallet}
      />

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Xóa ví?"
        description={`Bạn có chắc muốn xoá ví "${deleting?.name}"? Ví sẽ chỉ xoá được nếu chưa có giao dịch nào.`}
        loading={delLoading}
        onConfirm={handleDelete}
      />
    </div>
  );
}
