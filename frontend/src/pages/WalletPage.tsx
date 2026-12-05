/**
 * Trang Vi (/wallets): danh sach vi va tong so du (quy doi ve tien te chinh; ghi chu loai tien chua co ty gia),
 * them / sua / xoa vi (chi xoa duoc vi chua co giao dich), chuyen tien giua vi, doi soat, xem bien dong so du,
 * chia se vi (moi thanh vien), loi moi tham gia vi cua nguoi khac, cac vi nguoi khac chia se cho minh.
 * Cac hop thoai nam trong components/wallet/.
 */

import { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, Check, History, LogOut, Plus, Pencil, Scale, Share2, Trash2, Users, Wallet as WalletIcon, X } from "lucide-react";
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
import { WalletMembersDialog } from "@/components/wallet/WalletMembersDialog";
import { SharedWalletDialog } from "@/components/wallet/SharedWalletDialog";
import type { WalletInvitation } from "@/services/walletService";
import { walletService } from "@/services/walletService";
import { onTransactionsChanged, onWalletsChanged } from "@/lib/realtime";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { SharedWallet, Wallet } from "@/types";
import { toastError } from "@/lib/notify";

/** Nhan tieng Viet cua loai vi */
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
  // Moi hop thoai mo theo 1 vi: null = dang dong
  const [historyWallet, setHistoryWallet] = useState<Wallet | null>(null);
  const [reconcileWallet, setReconcileWallet] = useState<Wallet | null>(null);
  const [sharingWallet, setSharingWallet] = useState<Wallet | null>(null);
  const [sharedWallets, setSharedWallets] = useState<SharedWallet[]>([]);
  const [openShared, setOpenShared] = useState<SharedWallet | null>(null);
  const [invitations, setInvitations] = useState<WalletInvitation[]>([]);
  const [deleting, setDeleting] = useState<Wallet | null>(null);
  const [delLoading, setDelLoading] = useState(false);

  // Tai danh sach vi + tong so du. silent = tai lai ngam (khong hien khung cho), dung sau moi thao tac
  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!silent) setLoading(true);
    try {
      const { wallets, totalBalance, baseCurrency = "VND", balancesByCurrency = {}, unconverted = [], sharedWallets = [] } =
        await walletService.list();
      setWallets(wallets);
      setSharedWallets(sharedWallets);
      // Loi moi tai rieng, khong chan danh sach vi
      walletService.invitations().then(setInvitations).catch(() => setInvitations([]));
      setTotalBalance(totalBalance);
      setBaseCurrency(baseCurrency);
      setUnconverted(unconverted);
      // ngoai te: tong da quy doi, hien them so goc de doi chieu
      setOtherCurrencies(Object.entries(balancesByCurrency).filter(([cur]) => cur !== baseCurrency));
    } catch (err) {
      toastError(err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Giao dich / vi doi (o day hoac thiet bi khac) -> tai lai ngam de so du luon dung
  useEffect(() => onTransactionsChanged(() => {
    void load({ silent: true });
  }), [load]);

  useEffect(() => onWalletsChanged(() => {
    void load({ silent: true });
  }), [load]);

  // Xoa vi: backend tu choi neu vi da co giao dich
  const handleDelete = async () => {
    if (!deleting) return;
    setDelLoading(true);
    try {
      await walletService.remove(deleting.id);
      toast.success("Đã xoá ví");
      setDeleting(null);
      void load({ silent: true });
    } catch (err) {
      toastError(err);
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

      {invitations.length > 0 && (
        <div className="mb-4 space-y-2">
          {invitations.map((inv) => (
            <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
              <span>
                <b>{inv.invitedBy?.displayName || "Ai đó"}</b> mời bạn {inv.role === "editor" ? "cùng ghi chép" : "xem"} ví{" "}
                <b>{inv.wallet.name}</b>
              </span>
              <span className="flex gap-2">
                <Button
                  size="sm"
                  onClick={async () => {
                    try {
                      // Chap nhan loi moi -> vi xuat hien o muc "Vi duoc chia se voi ban"
                      await walletService.respondInvitation(inv.id, true);
                      toast.success(`Đã tham gia ví "${inv.wallet.name}"`);
                      void load({ silent: true });
                    } catch (err) {
                      toastError(err);
                    }
                  }}
                >
                  <Check className="size-4" /> Chấp nhận
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    try {
                      await walletService.respondInvitation(inv.id, false);
                      setInvitations((list) => list.filter((x) => x.id !== inv.id));
                    } catch (err) {
                      toastError(err);
                    }
                  }}
                >
                  <X className="size-4" /> Từ chối
                </Button>
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="mb-4 flex justify-end">
        <Button
          variant="outline"
          onClick={() => setTransferOpen(true)}
          // Can it nhat 2 vi dang hoat dong moi chuyen tien duoc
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
                        onClick={() => setSharingWallet(w)}
                        title="Chia sẻ ví với người thân"
                        aria-label={`Chia sẻ ${w.name}`}
                      >
                        <Share2 className="size-4" />
                      </Button>
                    )}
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
                      aria-label={`Sửa ví ${w.name}`}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => setDeleting(w)}
                      className="text-destructive hover:text-destructive"
                      aria-label={`Xoá ví ${w.name}`}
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

      {sharedWallets.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <Users className="size-5" /> Ví được chia sẻ với bạn
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {sharedWallets.map((w) => (
              <Card key={w.id} className="card-hover">
                <CardContent className="p-5">
                  <div className="mb-3 flex items-start justify-between">
                    <IconBubble icon={w.icon} color={w.color} size="lg" />
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      title="Rời ví"
                      aria-label={`Rời ví ${w.name}`}
                      onClick={async () => {
                        try {
                          // Roi vi chung = xoa chinh minh khoi danh sach thanh vien
                          await walletService.removeMember(w.id, w.membershipId);
                          toast.success("Đã rời ví");
                          void load({ silent: true });
                        } catch (err) {
                          toastError(err);
                        }
                      }}
                    >
                      <LogOut className="size-4" />
                    </Button>
                  </div>
                  <h3 className="text-lg font-semibold">{w.name}</h3>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Badge variant="secondary">{w.sharedRole === "editor" ? "Được ghi chép" : "Chỉ xem"}</Badge>
                    <Badge variant="outline">của {w.owner?.displayName || "người khác"}</Badge>
                  </div>
                  <p className="mt-3 text-2xl font-bold" style={{ color: w.color }}>
                    {formatCurrency(w.balance, w.currency)}
                  </p>
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => setOpenShared(w)}>
                    Xem giao dịch
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      <WalletMembersDialog wallet={sharingWallet} onClose={() => setSharingWallet(null)} />
      <SharedWalletDialog wallet={openShared} onClose={() => setOpenShared(null)} />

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
