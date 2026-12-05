/**
 * Su kien noi bo giua cac trang (khong qua mang): khi giao dich / vi doi, trang khac dang mo tu tai lai.
 * Socket nhan "data:changed" tu server cung phat lai cac su kien nay.
 */

/** Ten su kien window cho giao dich / vi */
export const TRANSACTIONS_CHANGED_EVENT = "money-manager:transactions-changed";
export const WALLETS_CHANGED_EVENT = "money-manager:wallets-changed";

/** Kieu thay doi giao dich */
export type TransactionsChangedAction =
  | "create"
  | "update"
  | "delete"
  | "bulk-delete"
  | "restore";

/** Noi dung su kien giao dich doi (loai thay doi, cac id lien quan...) */
export interface TransactionsChangedDetail {
  action: TransactionsChangedAction;
  ids?: number[];
}

/** Phat su kien "giao dich vua doi" (sau khi tao / sua / xoa thanh cong) */
export const notifyTransactionsChanged = (detail: TransactionsChangedDetail) => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(TRANSACTIONS_CHANGED_EVENT, { detail }));
};

/** Dang ky nghe su kien giao dich; tra ham huy dang ky (goi trong cleanup cua useEffect) */
export const onTransactionsChanged = (handler: (detail: TransactionsChangedDetail) => void) => {
  if (typeof window === "undefined") return () => {};

  // Lay detail tu CustomEvent roi goi handler
  const listener = (event: Event) => {
    handler((event as CustomEvent<TransactionsChangedDetail>).detail);
  };

  window.addEventListener(TRANSACTIONS_CHANGED_EVENT, listener);
  return () => window.removeEventListener(TRANSACTIONS_CHANGED_EVENT, listener);
};

/** Kieu thay doi vi */
export type WalletsChangedAction =
  | "create"
  | "update"
  | "delete"
  | "transfer";

/** Noi dung su kien vi doi */
export interface WalletsChangedDetail {
  action: WalletsChangedAction;
  ids?: number[];
}

/** Phat su kien "vi / so du vua doi" */
export const notifyWalletsChanged = (detail: WalletsChangedDetail) => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(WALLETS_CHANGED_EVENT, { detail }));
};

/** Dang ky nghe su kien vi; tra ham huy dang ky */
export const onWalletsChanged = (handler: (detail: WalletsChangedDetail) => void) => {
  if (typeof window === "undefined") return () => {};

  // Lay detail tu CustomEvent roi goi handler
  const listener = (event: Event) => {
    handler((event as CustomEvent<WalletsChangedDetail>).detail);
  };

  window.addEventListener(WALLETS_CHANGED_EVENT, listener);
  return () => window.removeEventListener(WALLETS_CHANGED_EVENT, listener);
};
