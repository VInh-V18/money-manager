/**
 * Kiem thu tich hop (API + MySQL that): Dang ky thiet bi nhan thong bao day, Gui Web Push, Gui FCM (app dien thoai).
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/push.test.js
 */

import crypto from "node:crypto";
import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from "vitest";
import webpush from "web-push";
import jwt from "jsonwebtoken";
import { api, createUser } from "../helpers/factory.js";
import env from "../../src/config/env.js";
import { sequelize, NotificationPreference, PushSubscription } from "../../src/models/index.js";
import { resetPushForTesting, sendPushToUser } from "../../src/services/pushService.js";
import { createNotification } from "../../src/services/notificationService.js";
import { sleep } from "../../src/utils/async.js";

const vapid = webpush.generateVAPIDKeys();
/** Khoa cua "trinh duyet" (p256dh + auth) nhu PushSubscription that */
const browserSubscription = (endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`) => {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  return { endpoint, keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: crypto.randomBytes(16).toString("base64url") } };
};

const original = { ...env };
beforeEach(() => {
  Object.assign(env, { VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: "mailto:test@example.com" });
  resetPushForTesting();
});
afterEach(() => {
  Object.assign(env, { VAPID_PUBLIC_KEY: original.VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: original.VAPID_PRIVATE_KEY, FCM_SERVICE_ACCOUNT: original.FCM_SERVICE_ACCOUNT });
  vi.restoreAllMocks();
  resetPushForTesting();
});
afterAll(() => sequelize.close());

describe("Đăng ký thiết bị nhận thông báo đẩy", () => {
  it("config trả khoá công khai; đăng ký / huỷ; endpoint chuyển chủ khi thiết bị đổi tài khoản", async () => {
    const a = await createUser();
    const b = await createUser();
    const config = await api().get("/api/push/config").set(a.auth);
    expect(config.body.data).toEqual({ webPush: { enabled: true, publicKey: vapid.publicKey }, fcm: { enabled: false } });

    const sub = browserSubscription();
    expect((await api().post("/api/push/subscriptions").set(a.auth).send({ kind: "webpush", subscription: sub })).status).toBe(200);
    expect((await api().post("/api/push/subscriptions").set(a.auth).send({ kind: "webpush", subscription: sub })).status).toBe(200);
    expect(await PushSubscription.count({ where: { userId: a.user.id } })).toBe(1);

    await api().post("/api/push/subscriptions").set(b.auth).send({ kind: "webpush", subscription: sub }).expect(200);
    expect(await PushSubscription.count({ where: { userId: a.user.id } })).toBe(0);
    expect(await PushSubscription.count({ where: { userId: b.user.id } })).toBe(1);

    const bad = await api().post("/api/push/subscriptions").set(b.auth).send({ kind: "webpush", subscription: { ...sub, endpoint: "http://evil.local/x" } });
    expect(bad.status).toBe(400);
    const del = await api().delete("/api/push/subscriptions").set(b.auth).send({ endpoint: sub.endpoint });
    expect(del.body.data.removed).toBe(true);
  });
});

describe("Gửi Web Push", () => {
  it("mã hoá payload bằng khoá trình duyệt + ký VAPID; endpoint hết hạn (410) bị xoá", async () => {
    const { user } = await createUser();
    const live = browserSubscription();
    const dead = browserSubscription();
    for (const s of [live, dead]) {
      await PushSubscription.create({ userId: user.id, kind: "webpush", endpoint: s.endpoint, endpointHash: crypto.createHash("sha256").update(s.endpoint).digest("hex"), keys: s.keys, platform: "web" });
    }
    const calls = [];
    vi.spyOn(webpush, "sendNotification").mockImplementation(async (subscription, payload, options) => {
      // chay that phan ma hoa + chu ky VAPID de chac khoa/payload hop le
      const details = webpush.generateRequestDetails(subscription, payload, { ...options, vapidDetails: { subject: "mailto:test@example.com", publicKey: vapid.publicKey, privateKey: vapid.privateKey } });
      calls.push({ subscription, payload: JSON.parse(payload), details });
      if (subscription.endpoint === dead.endpoint) throw Object.assign(new Error("Gone"), { statusCode: 410 });
      return { statusCode: 201 };
    });

    const result = await sendPushToUser(user.id, { title: "Ngân sách sắp hết", body: "Đã dùng 92%", url: "/budgets", tag: "budget_warning" });
    expect(result).toEqual({ sent: 1, removed: 1, failed: 0 });
    expect(calls[0].payload).toEqual({ title: "Ngân sách sắp hết", body: "Đã dùng 92%", url: "/budgets", tag: "budget_warning" });
    expect(calls[0].details.headers.Authorization).toMatch(/^vapid t=.+, k=/);
    expect(calls[0].details.headers["Content-Encoding"]).toBe("aes128gcm");
    expect(await PushSubscription.count({ where: { userId: user.id } })).toBe(1);
  });

  it("thông báo trong app tự đẩy tới thiết bị; người dùng tắt push thì không gửi", async () => {
    const { user } = await createUser();
    const s = browserSubscription();
    await PushSubscription.create({ userId: user.id, kind: "webpush", endpoint: s.endpoint, endpointHash: crypto.createHash("sha256").update(s.endpoint).digest("hex"), keys: s.keys, platform: "web" });
    const spy = vi.spyOn(webpush, "sendNotification").mockResolvedValue({ statusCode: 201 });
    await createNotification(user.id, { type: "low_balance", title: "Ví sắp hết tiền", message: "Còn 50.000đ", severity: "warning" });
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    await NotificationPreference.update({ pushEnabled: false }, { where: { userId: user.id } });
    await createNotification(user.id, { type: "low_balance", title: "Lần 2", message: "x" });
    await sleep(50);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("Gửi FCM (app điện thoại)", () => {
  it("lấy access token bằng JWT service account (RS256), gửi HTTP v1; token đã gỡ app bị xoá", async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    env.FCM_SERVICE_ACCOUNT = JSON.stringify({
      project_id: "money-test",
      client_email: "push@money-test.iam.gserviceaccount.com",
      private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    });
    const { user } = await createUser();
    for (const token of ["token-ok-0123456789abcdef", "token-gone-0123456789abcdef"]) {
      await PushSubscription.create({ userId: user.id, kind: "fcm", endpoint: token, endpointHash: crypto.createHash("sha256").update(token).digest("hex"), platform: "android" });
    }
    const requests = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      requests.push({ url: String(url), init });
      if (String(url).startsWith("https://oauth2.googleapis.com/token")) {
        const assertion = new URLSearchParams(String(init.body)).get("assertion");
        const claims = jwt.verify(assertion, publicKey, { algorithms: ["RS256"] });
        expect(claims).toMatchObject({ iss: "push@money-test.iam.gserviceaccount.com", scope: "https://www.googleapis.com/auth/firebase.messaging" });
        return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), { status: 200 });
      }
      const body = JSON.parse(String(init.body));
      expect(init.headers.Authorization).toBe("Bearer ya29.test");
      if (body.message.token.startsWith("token-gone")) return new Response(JSON.stringify({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }), { status: 404 });
      return new Response(JSON.stringify({ name: "projects/money-test/messages/1" }), { status: 200 });
    });

    const result = await sendPushToUser(user.id, { title: "Hóa đơn sắp đến hạn", body: "Internet 250.000đ", url: "/fixed-expenses" });
    expect(result).toEqual({ sent: 1, removed: 1, failed: 0 });
    const sends = requests.filter((r) => r.url.includes("/messages:send"));
    expect(sends[0].url).toBe("https://fcm.googleapis.com/v1/projects/money-test/messages:send");
    // access token duoc dung lai cho moi thiet bi (chi xin 1 lan)
    expect(requests.filter((r) => r.url.startsWith("https://oauth2")).length).toBe(1);
  });
});
