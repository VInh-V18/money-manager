import { z } from "zod";

export const pushSubscribeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("webpush"),
    subscription: z.object({
      endpoint: z.url().max(1000),
      keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(4).max(100) }),
    }),
  }),
  z.object({
    kind: z.literal("fcm"),
    token: z.string().min(20).max(1000),
    platform: z.enum(["android", "ios"]).default("android"),
  }),
]);

export const pushUnsubscribeSchema = z.object({ endpoint: z.string().min(10).max(1000) });
