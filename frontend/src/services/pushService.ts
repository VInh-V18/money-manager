import api from "@/lib/axios";

export interface PushConfig {
  webPush: { enabled: boolean; publicKey: string | null };
  fcm: { enabled: boolean };
}

export const pushService = {
  config: () => api.get("/push/config").then((r) => r.data.data as PushConfig),
  subscribeWeb: (subscription: PushSubscriptionJSON) =>
    api.post("/push/subscriptions", { kind: "webpush", subscription }).then((r) => r.data),
  subscribeNative: (token: string, platform: "android" | "ios") =>
    api.post("/push/subscriptions", { kind: "fcm", token, platform }).then((r) => r.data),
  unsubscribe: (endpoint: string) => api.delete("/push/subscriptions", { data: { endpoint } }).then((r) => r.data),
  test: () => api.post("/push/test").then((r) => ({ message: r.data.message as string, ...(r.data.data as { sent: number }) })),
};
