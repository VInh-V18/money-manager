/** Hook dung chung: tai danh sach vi + danh muc cho form va bo loc (trang Giao dich, Chi co dinh, Mau chi nhanh...). */

import { useCallback, useEffect, useState } from "react";
import { categoryService, walletService } from "@/services/walletService";
import { toastError } from "@/lib/notify";
import type { Category, Wallet } from "@/types";

/** Tuy chon cua useReferenceData */
interface Options {
  /** Chi lay danh muc thu hoac chi */
  categoryType?: "income" | "expense";
  /** Bo vi da ngung hoat dong (form tao giao dich) */
  activeWalletsOnly?: boolean;
  /** false: chua tai (vd dialog dang dong) */
  enabled?: boolean;
  /** Bao loi bang toast; mac dinh im lang vi trang van dung duoc khi thieu du lieu phu */
  notifyOnError?: boolean;
}

/**
 * Vi + danh muc cho form va bo loc. Truoc day moi trang tu goi 2 API va tu giu state.
 *
 *   const { wallets, categories } = useReferenceData({ categoryType: "expense" });
 */
export function useReferenceData({ categoryType, activeWalletsOnly = false, enabled = true, notifyOnError = false }: Options = {}) {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(enabled);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [walletData, categoryData] = await Promise.all([walletService.list(), categoryService.list(categoryType)]);
      setWallets(activeWalletsOnly ? walletData.wallets.filter((w) => w.isActive) : walletData.wallets);
      setCategories(categoryData);
    } catch (err) {
      if (notifyOnError) toastError(err);
    } finally {
      setLoading(false);
    }
  }, [categoryType, activeWalletsOnly, notifyOnError]);

  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  return { wallets, categories, loading, reload };
}
