/**
 * Goi API /api/push: dang ky / huy thiet bi nhan thong bao day.
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";

/** May chu bat loai thong bao day nao (web push can khoa VAPID cong khai) */
export interface PushConfig {
  webPush: { enabled: boolean; publicKey: string | null };
  fcm: { enabled: boolean };
}

export const pushService = {
  // GET /api/push/config: Khoa VAPID cong khai + push nao da bat tren may chu
  config: () => api.get("/push/config").then((r) => r.data.data as PushConfig),
  // POST /api/push/subscriptions: Dang ky thiet bi nhan thong bao day (Web Push / FCM)
  subscribeWeb: (subscription: PushSubscriptionJSON) =>
    api.post("/push/subscriptions", { kind: "webpush", subscription }).then((r) => r.data),
  // POST /api/push/subscriptions: Dang ky thiet bi nhan thong bao day (Web Push / FCM)
  subscribeNative: (token: string, platform: "android" | "ios") =>
    api.post("/push/subscriptions", { kind: "fcm", token, platform }).then((r) => r.data),
  // DELETE /api/push/subscriptions: Huy dang ky thong bao day cua thiet bi
  unsubscribe: (endpoint: string) => api.delete("/push/subscriptions", { data: { endpoint } }).then((r) => r.data),
  // POST /api/push/test: Gui thong bao day thu toi moi thiet bi cua toi
  test: () => api.post("/push/test").then((r) => ({ message: r.data.message as string, ...(r.data.data as { sent: number }) })),
};
