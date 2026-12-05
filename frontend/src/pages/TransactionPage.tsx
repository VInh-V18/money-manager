/**
 * Trang Giao dich (/transactions): danh sach giao dich phan trang kieu cursor (cuon toi cuoi tu tai them),
 * tim kiem, bang loc + bo loc da luu tren may, chon nhieu de xoa, thung rac (khoi phuc), nhap sao ke,
 * them / sua / xoa giao dich. /transactions?new=1 mo san form them moi (nut o Tong quan, phim tat app).
 * Tu tai lai ngam khi giao dich doi o tab nay hoac thiet bi khac.
 */

import { useRef, useEffect, useState, useCallback } from "react";
import { useSearchParams } from "react-router";
import { Plus, Pencil, Trash2, Filter, Search, ListOrdered, ArrowUpRight, ArrowDownRight, RotateCcw, Receipt, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/avatar";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { IconBubble } from "@/components/common/IconBubble";
import { TransactionFormDialog } from "@/components/transaction/TransactionFormDialog";
import { transactionService, type ListTxQuery } from "@/services/transactionService";
import { openAsset } from "@/lib/assets";
import { onTransactionsChanged } from "@/lib/realtime";
import { formatCurrency, formatDate } from "@/lib/utils";
import { StatementImportDialog } from "@/components/import/StatementImportDialog";
import type { Transaction } from "@/types";
import { toastError } from "@/lib/notify";
import { useReferenceData } from "@/hooks/useReferenceData";
import { useSavedFilters } from "@/hooks/useSavedFilters";
import { TransactionFilterPanel } from "@/components/transaction/TransactionFilterPanel";
import { TransactionTrashCard } from "@/components/transaction/TransactionTrashCard";

// Khoa localStorage luu cac bo loc da dat ten
const SAVED_FILTERS_KEY = "money-manager:saved-transaction-filters";

export default function TransactionPage() {
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<Transaction[]>([]);
  // phan trang keyset: tai them khi cuon, tong chi lay o trang dau
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // So dong dang hien (doc trong load ma khong can them dependency)
  const itemsCountRef = useRef(0);
  // doi bo loc khi trang cu chua tai xong -> bo ket qua cu (khong tron danh sach)
  const requestIdRef = useRef(0);
  // Phan tu cuoi danh sach: lot vao man hinh thi tai them
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  // Vi + danh muc cho bang loc
  const { wallets, categories } = useReferenceData();
  const [loading, setLoading] = useState(true);
  const [showFilter, setShowFilter] = useState(false);
  const { savedFilters, save: saveFilter, remove: removeSavedFilter } = useSavedFilters<ListTxQuery>(SAVED_FILTERS_KEY);
  const [showTrash, setShowTrash] = useState(false);

  // filters
  const [filter, setFilter] = useState<ListTxQuery>({
    page: 1,
    limit: 20,
    sortBy: "transactionDate",
    sortDir: "desc",
  });

  // dialogs
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [deleting, setDeleting] = useState<Transaction | null>(null);
  const [delLoading, setDelLoading] = useState(false);
  // Cac giao dich dang duoc chon de xoa hang loat
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleteLoading, setBulkDeleteLoading] = useState(false);

  // Tai trang dau theo bo loc hien tai. silent = tai lai ngam: giu so dong dang hien va giu cac dong dang chon con ton tai
  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    const requestId = ++requestIdRef.current;
    if (!silent) setLoading(true);
    try {
      const { page: _page, ...query } = filter;
      // tai lai ngam (du lieu doi tu thiet bi khac): giu so dong dang hien, toi da 100
      const limit = silent ? Math.min(100, Math.max(query.limit || 20, itemsCountRef.current)) : query.limit || 20;
      const data = await transactionService.listCursor({ ...query, limit });
      if (requestId !== requestIdRef.current) return;
      setItems(data.items);
      itemsCountRef.current = data.items.length;
      setTotal(data.total ?? data.items.length);
      setNextCursor(data.nextCursor);
      setSelectedIds((prev) => (silent ? new Set([...prev].filter((id) => data.items.some((t) => t.id === id))) : new Set()));
    } catch (err) {
      if (requestId === requestIdRef.current) toastError(err);
    } finally {
      if (!silent && requestId === requestIdRef.current) setLoading(false);
    }
  }, [filter]);

  // Tai trang tiep theo bang nextCursor, bo dong trung (giao dich moi them co the day dong cu xuong trang sau)
  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    const requestId = requestIdRef.current;
    setLoadingMore(true);
    try {
      const { page: _page, ...query } = filter;
      const data = await transactionService.listCursor(query, nextCursor);
      if (requestId !== requestIdRef.current) return; // bo loc da doi trong luc tai
      setItems((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        const merged = [...prev, ...data.items.filter((t) => !seen.has(t.id))];
        itemsCountRef.current = merged.length;
        return merged;
      });
      setNextCursor(data.nextCursor);
    } catch (err) {
      toastError(err);
    } finally {
      setLoadingMore(false);
    }
  }, [filter, nextCursor, loadingMore]);

  // cuon toi cuoi danh sach -> tu tai them (nut "Tải thêm" van con cho ban phim / trinh doc man hinh)
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || !nextCursor || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void loadMore();
    }, { rootMargin: "400px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [nextCursor, loadMore]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => onTransactionsChanged(() => {
    void load({ silent: true });
  }), [load]);

  // mở form khi có ?new=1
  useEffect(() => {
    if (params.get("new") === "1") {
      setEditing(null);
      setFormOpen(true);
      params.delete("new");
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  // Xoa 1 giao dich (vao thung rac); backend hoan lai so du vi
  const handleDelete = async () => {
    if (!deleting) return;
    setDelLoading(true);
    try {
      await transactionService.remove(deleting.id);
      toast.success("Đã xoá giao dịch");
      setDeleting(null);
      void load({ silent: true });
    } catch (err) {
      toastError(err);
    } finally {
      setDelLoading(false);
    }
  };

  // Xoa cac giao dich dang chon
  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkDeleteLoading(true);
    try {
      const res = await transactionService.removeMany(ids);
      toast.success(res.message || `Đã xoá ${ids.length} giao dịch`);
      setBulkDeleteOpen(false);
      setSelectedIds(new Set());
      void load({ silent: true });
    } catch (err) {
      toastError(err);
    } finally {
      setBulkDeleteLoading(false);
    }
  };

  const toggleTrash = () => setShowTrash((current) => !current);

  const toggleSelected = (id: number) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allCurrentPageSelected =
    items.length > 0 && items.every((tx) => selectedIds.has(tx.id));

  // Chon / bo chon tat ca dong dang hien
  const toggleCurrentPage = () => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allCurrentPageSelected) {
        items.forEach((tx) => next.delete(tx.id));
      } else {
        items.forEach((tx) => next.add(tx.id));
      }
      return next;
    });
  };

  // Doi bo loc -> ve trang 1 (load moi vi filter doi)
  const updateFilter = (patch: Partial<ListTxQuery>) => {
    setFilter((f) => ({ ...f, ...patch, page: patch.page ?? 1 }));
  };

  const clearFilters = () => {
    setFilter({ page: 1, limit: 20, sortBy: "transactionDate", sortDir: "desc" });
  };

  // Luu bo loc hien tai voi ten nguoi dung nhap
  const saveCurrentFilter = () => {
    const name = window.prompt("Nhập tên bộ lọc");
    if (!name?.trim()) return;
    saveFilter(name.trim(), {
      ...filter,
      page: 1,
      limit: filter.limit || 20,
      sortBy: filter.sortBy || "transactionDate",
      sortDir: filter.sortDir || "desc",
    });
  };

  const applySavedFilter = (id: string) => {
    const item = savedFilters.find((saved) => saved.id === id);
    if (!item) return;
    setFilter({ ...item.filter, page: 1 });
  };

  // So bo loc dang bat (hien tren nut "Bo loc")
  const activeFilterCount = [
    filter.type,
    filter.walletId,
    filter.categoryId,
    filter.fromDate,
    filter.toDate,
    filter.search,
    filter.tag,
    filter.hasReceipt,
  ].filter(Boolean).length;

  return (
    <div>
      <PageHeader
        title="Giao dịch"
        description={`Tổng ${total} giao dịch`}
        action={
          <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end">
            {selectedIds.size > 0 && (
              <Button variant="destructive" onClick={() => setBulkDeleteOpen(true)} className="flex-1 sm:flex-none">
                <Trash2 className="size-4" /> Xóa đã chọn ({selectedIds.size})
              </Button>
            )}
            <Button variant="outline" onClick={() => setImportOpen(true)} className="flex-1 sm:flex-none">
              <FileSpreadsheet className="size-4" /> Nhập sao kê
            </Button>
            <Button onClick={() => { setEditing(null); setFormOpen(true); }} className="flex-1 sm:flex-none">
              <Plus className="size-4" /> Thêm giao dịch
            </Button>
            <Button variant="outline" onClick={toggleTrash} className="flex-1 sm:flex-none">
              <RotateCcw className="size-4" /> Thùng rác
            </Button>
          </div>
        }
      />

      {/* Search + Filter toggle */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            placeholder="Tìm kiếm theo mô tả, ghi chú..."
            value={filter.search || ""}
            onChange={(e) => updateFilter({ search: e.target.value || undefined })}
            className="pl-9"
          />
        </div>
        <Button variant="outline" onClick={() => setShowFilter((s) => !s)} className="relative w-full sm:w-auto">
          <Filter className="size-4" />
          Bộ lọc
          {activeFilterCount > 0 && (
            <Badge variant="default" className="absolute -top-2 -right-2 px-1.5 py-0">
              {activeFilterCount}
            </Badge>
          )}
        </Button>
      </div>

      {/* Filter panel */}
      {showFilter && (
        <TransactionFilterPanel
          filter={filter}
          wallets={wallets}
          categories={categories}
          savedFilters={savedFilters}
          onChange={updateFilter}
          onClear={clearFilters}
          onSaveCurrent={saveCurrentFilter}
          onApplySaved={applySavedFilter}
          onRemoveSaved={removeSavedFilter}
        />
      )}

      {showTrash && (
        <TransactionTrashCard onClose={() => setShowTrash(false)} onRestored={() => load({ silent: true })} />
      )}

      {!loading && items.length > 0 && (
        <div className="mb-3 flex flex-col gap-3 rounded-lg border bg-card px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:px-4">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={allCurrentPageSelected}
              onChange={toggleCurrentPage}
              className="size-4 rounded border-input"
            />
            Chọn tất cả trang này
          </label>
          {selectedIds.size > 0 && (
            <Button size="sm" variant="destructive" onClick={() => setBulkDeleteOpen(true)} className="w-full sm:w-auto">
              <Trash2 className="size-4" /> Xóa {selectedIds.size} giao dịch
            </Button>
          )}
        </div>
      )}

      {/* List */}
      {loading ? (
        <Card><CardContent className="p-8">Đang tải...</CardContent></Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={ListOrdered}
          title="Không có giao dịch"
          description={activeFilterCount > 0 ? "Thử thay đổi bộ lọc" : "Hãy thêm giao dịch đầu tiên"}
          action={
            <Button onClick={() => { setEditing(null); setFormOpen(true); }}>
              <Plus className="size-4" /> Thêm
            </Button>
          }
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y">
              {items.map((tx) => (
                <li key={tx.id} className="flex flex-wrap items-start gap-3 p-3 transition hover:bg-accent/50 sm:flex-nowrap sm:items-center sm:gap-4 sm:p-4">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(tx.id)}
                    onChange={() => toggleSelected(tx.id)}
                    className="size-4 shrink-0 rounded border-input"
                    aria-label={`Chọn giao dịch ${tx.description || tx.id}`}
                  />
                  <IconBubble icon={tx.Category?.icon} color={tx.Category?.color} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium truncate">
                      {tx.description || tx.Category?.name || "(không có mô tả)"}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground mt-0.5">
                      <span>{formatDate(tx.transactionDate)}</span>
                      {tx.transactionTime && (
                        <>
                          <span>·</span>
                          <span>{tx.transactionTime.slice(0, 5)}</span>
                        </>
                      )}
                      <span>·</span>
                      <span>{tx.Wallet?.name}</span>
                      {tx.Category?.name && (
                        <>
                          <span>·</span>
                          <span>{tx.Category.name}</span>
                        </>
                      )}
                      {tx.subType !== "regular" && tx.subType && (
                        <Badge variant="outline" className="text-[10px] py-0">{tx.subType}</Badge>
                      )}
                      {Array.isArray(tx.metadata?.tags) && tx.metadata.tags.slice(0, 3).map((tag) => (
                        <Badge key={String(tag)} variant="secondary" className="text-[10px] py-0">
                          #{String(tag)}
                        </Badge>
                      ))}
                      {tx.receiptUrl && (
                        <button
                          type="button"
                          onClick={() => openAsset(tx.receiptUrl!).catch(() => toast.error("Không mở được ảnh hóa đơn"))}
                          className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-accent"
                        >
                          <Receipt className="size-3" />
                          Hóa đơn
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="ml-9 flex w-[calc(100%-2.25rem)] items-center justify-between gap-2 text-left sm:ml-0 sm:block sm:w-auto sm:shrink-0 sm:text-right">
                    <p className={`flex items-center gap-1 font-semibold ${tx.type === "income" ? "text-income" : "text-expense"}`}>
                      {tx.type === "income" ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />}
                      {formatCurrency(tx.amount, tx.Wallet?.currency)}
                    </p>
                    {/* Nut sua / xoa: ban dien thoai nam canh so tien, ban may tinh o cot rieng ben phai */}
                    <div className="flex shrink-0 gap-1 sm:hidden">
                      <Button size="icon-sm" variant="ghost" onClick={() => { setEditing(tx); setFormOpen(true); }} aria-label={`Sửa giao dịch ${tx.description || ""}`.trim()}>
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        onClick={() => setDeleting(tx)}
                        className="text-destructive hover:text-destructive"
                        aria-label={`Xoá giao dịch ${tx.description || ""}`.trim()}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="hidden shrink-0 gap-1 sm:flex">
                    <Button size="icon-sm" variant="ghost" onClick={() => { setEditing(tx); setFormOpen(true); }} aria-label={`Sửa giao dịch ${tx.description || ""}`.trim()}>
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => setDeleting(tx)}
                      className="text-destructive hover:text-destructive"
                      aria-label={`Xoá giao dịch ${tx.description || ""}`.trim()}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Tai them (phan trang cursor) */}
      {items.length > 0 && (
        <div ref={loadMoreRef} className="mt-4 flex flex-col items-center gap-2">
          <p className="text-sm text-muted-foreground">
            Đang hiện {items.length} / {total} giao dịch
          </p>
          {nextCursor && (
            <Button variant="outline" size="sm" onClick={() => void loadMore()} loading={loadingMore}>
              Tải thêm
            </Button>
          )}
        </div>
      )}

      <TransactionFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        transaction={editing}
        onSaved={() => load({ silent: true })}
      />

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Xóa giao dịch?"
        description="Số dư của ví sẽ được điều chỉnh tương ứng."
        loading={delLoading}
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title={`Xóa ${selectedIds.size} giao dịch?`}
        description="Số dư của các ví liên quan sẽ được hoàn tác theo từng giao dịch đã chọn."
        loading={bulkDeleteLoading}
        onConfirm={handleBulkDelete}
      />
      <StatementImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
