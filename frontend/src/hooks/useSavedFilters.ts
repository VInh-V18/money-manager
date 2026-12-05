/** Hook luu bo loc da dat ten tren thiet bi (localStorage), dung cho trang Giao dich. */

import { useCallback, useState } from "react";

/** 1 bo loc da luu: ten nguoi dung dat + gia tri bo loc */
export interface SavedFilter<T> {
  id: string;
  name: string;
  filter: T;
}

/** Doc danh sach da luu; chua co / du lieu hong -> mang rong */
const read = <T,>(key: string): SavedFilter<T>[] => {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/** Ghi that bai (che do rieng tu, het dung luong...) khong duoc lam hong thao tac: van giu trong bo nho */
const write = <T,>(key: string, items: SavedFilter<T>[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    /* chi mat ban luu giua cac lan mo app */
  }
};

/** Bo loc da luu tren thiet bi (localStorage), moi nhat dung dau, toi da `max` muc */
export function useSavedFilters<T>(storageKey: string, max = 10) {
  const [savedFilters, setSavedFilters] = useState<SavedFilter<T>[]>(() => read<T>(storageKey));

  const save = useCallback(
    (name: string, filter: T) => {
      setSavedFilters((current) => {
        const next = [{ id: crypto.randomUUID(), name, filter }, ...current].slice(0, max);
        write(storageKey, next);
        return next;
      });
    },
    [storageKey, max]
  );

  const remove = useCallback(
    (id: string) => {
      setSavedFilters((current) => {
        const next = current.filter((item) => item.id !== id);
        write(storageKey, next);
        return next;
      });
    },
    [storageKey]
  );

  return { savedFilters, save, remove };
}
