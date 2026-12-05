/** Bat / tat / kiem tra thong bao day tren thiet bi dang dung (Web Push hoac FCM), dung o Cai dat -> Thong bao. */

import { Capacitor } from "@capacitor/core";
import { pushService } from "@/services/pushService";

/**
 * Thong bao day tren thiet bi nay:
 *  - trinh duyet / PWA: Web Push (VAPID) qua service worker
 *  - app Android/iOS: FCM qua @capacitor/push-notifications
 */
export type PushState = "unsupported" | "denied" | "off" | "on";

const NATIVE_TOKEN_KEY = "mm:pushToken";  // token FCM cua app luu tai may (de biet dang bat va huy khi tat)

/** Khoa VAPID dang base64url -> Uint8Array (dinh dang PushManager.subscribe can) */
const urlBase64ToUint8Array = (base64: string) => {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** Trinh duyet co du service worker + Push API + Notification */
const webSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Thiet bi nay nhan duoc thong bao day khong (app di dong luon duoc) */
export const pushSupported = () => Capacitor.isNativePlatform() || webSupported();

/** Trang thai tren thiet bi nay: khong ho tro / bi chan quyen / tat / dang bat */
export const getPushState = async (): Promise<PushState> => {
  if (Capacitor.isNativePlatform()) {
    const { PushNotifications } = await import("@capacitor/push-notifications");
    const permission = await PushNotifications.checkPermissions();
    if (permission.receive === "denied") return "denied";
    return localStorage.getItem(NATIVE_TOKEN_KEY) ? "on" : "off";
  }
  if (!webSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  return subscription ? "on" : "off";
};

/** App di dong: xin quyen, dang ky FCM lay token roi gui token len server */
const enableNative = async () => {
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const permission = await PushNotifications.requestPermissions();
  if (permission.receive !== "granted") throw new Error("Bạn chưa cho phép ứng dụng gửi thông báo");
  const token = await new Promise<string>((resolve, reject) => {
    void PushNotifications.addListener("registration", ({ value }) => resolve(value));
    void PushNotifications.addListener("registrationError", ({ error }) => reject(new Error(error)));
    void PushNotifications.register();
  });
  await pushService.subscribeNative(token, Capacitor.getPlatform() === "ios" ? "ios" : "android");
  localStorage.setItem(NATIVE_TOKEN_KEY, token);
};

/** Bat thong bao day: xin quyen, dang ky Web Push voi khoa VAPID cua server, gui subscription len server */
export const enablePush = async () => {
  if (Capacitor.isNativePlatform()) return enableNative();
  if (!webSupported()) throw new Error("Trình duyệt này chưa hỗ trợ thông báo đẩy");
  const config = await pushService.config();
  if (!config.webPush.enabled || !config.webPush.publicKey) throw new Error("Máy chủ chưa bật thông báo đẩy (thiếu khoá VAPID)");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Bạn chưa cho phép trang này gửi thông báo");
  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ||
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(config.webPush.publicKey),
    }));
  await pushService.subscribeWeb(subscription.toJSON());
};

/** Tat thong bao day: huy tren server truoc roi huy tren thiet bi */
export const disablePush = async () => {
  if (Capacitor.isNativePlatform()) {
    const token = localStorage.getItem(NATIVE_TOKEN_KEY);
    if (token) await pushService.unsubscribe(token).catch(() => undefined);
    localStorage.removeItem(NATIVE_TOKEN_KEY);
    const { PushNotifications } = await import("@capacitor/push-notifications");
    await PushNotifications.unregister().catch(() => undefined);
    return;
  }
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await pushService.unsubscribe(subscription.endpoint).catch(() => undefined);
  await subscription.unsubscribe();
};
