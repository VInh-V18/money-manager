/**
 * Cau noi voi app di dong (Capacitor): nhan biet dang chay trong app, deep link tu widget / phim tat,
 * nut Back cua Android, mo lien ket ngoai.
 */

import { Capacitor } from "@capacitor/core";

/** Dang chay trong app Android/iOS (Capacitor) thay vi trinh duyet */
export const isNativeApp = () => Capacitor.isNativePlatform();

/**
 * Deep link tu widget / phim tat cua app:
 *   moneymanager://quick-add          -> form them giao dich
 *   moneymanager://quick-add?voice=1  -> ghi nhanh (giong noi / go)
 */
export const routeForDeepLink = (url: string): string | null => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "moneymanager:" || parsed.hostname !== "quick-add") return null;
    return parsed.searchParams.get("voice") === "1" ? "/?quickAdd=voice" : "/transactions?new=1";
  } catch {
    return null;
  }
};

/** Nghe deep link + nut Back cua Android; tra ve ham huy */
export const initNativeBridge = async (navigate: (path: string) => void) => {
  if (!isNativeApp()) return () => {};
  const { App } = await import("@capacitor/app");
  const launch = await App.getLaunchUrl();
  const initial = launch?.url ? routeForDeepLink(launch.url) : null;
  if (initial) navigate(initial);
  const urlListener = await App.addListener("appUrlOpen", ({ url }) => {
    const path = routeForDeepLink(url);
    if (path) navigate(path);
  });
  const backListener = await App.addListener("backButton", ({ canGoBack }) => {
    if (canGoBack) window.history.back();
    else void App.exitApp();
  });
  return () => {
    void urlListener.remove();
    void backListener.remove();
  };
};

/**
 * Mo lien ket ngoai (t.me, trang ngan hang...) o tab / ung dung khac.
 * Trong app Capacitor, window.open voi URL ngoai duoc chuyen sang trinh duyet / app Telegram cua may.
 */
export const openExternal = (url: string) => {
  if (!/^https:\/\//i.test(url)) return false;
  // noopener -> window.open tra ve null du da mo; khong dung gia tri tra ve de kiem tra
  window.open(url, "_blank", "noopener,noreferrer");
  return true;
};
