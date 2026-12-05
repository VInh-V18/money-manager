/**
 * Kiem thu tich hop (API + MySQL that): Dang nhap Google, Dang nhap GitHub.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/oauth.test.js
 */

import { describe, it, expect, afterAll, afterEach, beforeAll, vi } from "vitest";
import * as OTPAuth from "otpauth";
import { api, createUser } from "../helpers/factory.js";
import env from "../../src/config/env.js";
import { sequelize, Category, RefreshToken, User } from "../../src/models/index.js";

const originalFetch = globalThis.fetch;
const testEnv = {
  GOOGLE_CLIENT_ID: "gid", GOOGLE_CLIENT_SECRET: "gsecret",
  GITHUB_CLIENT_ID: "hid", GITHUB_CLIENT_SECRET: "hsecret",
  CLIENT_URL: "https://app.test",
};
const originalEnv = Object.fromEntries(Object.keys(testEnv).map((key) => [key, env[key]]));

beforeAll(() => Object.assign(env, testEnv));
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  Object.assign(env, originalEnv);
  await sequelize.close();
});

const uniq = () => Math.random().toString(36).slice(2, 10);
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Gia lap nha cung cap OAuth: chi chan URL cua provider, con lai goi fetch that */
const mockProvider = (routes) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const hit = Object.entries(routes).find(([prefix]) => url.startsWith(prefix));
    return hit ? hit[1]() : originalFetch(input, init);
  });

const googleRoutes = (profile, token = { access_token: "google-token" }) => ({
  "https://oauth2.googleapis.com/token": () => json(token.access_token ? 200 : 400, token),
  "https://www.googleapis.com/oauth2/v3/userinfo": () => json(200, profile),
});

/** start -> callback (kem cookie nonce) -> tra ve URL frontend duoc redirect toi */
const runOAuth = async (provider, { from } = {}) => {
  const start = await api().get(`/api/auth/oauth/${provider}${from ? `?from=${encodeURIComponent(from)}` : ""}`);
  expect(start.status).toBe(302);
  const nonceCookie = start.headers["set-cookie"].find((c) => c.startsWith("oauth_state=")).split(";")[0];
  const state = new URL(start.headers.location).searchParams.get("state");
  const callback = await api()
    .get(`/api/auth/oauth/${provider}/callback?code=provider-code&state=${state}`)
    .set("Cookie", nonceCookie);
  expect(callback.status).toBe(302);
  return new URL(callback.headers.location);
};

const exchange = (code) => api().post("/api/auth/oauth/exchange").send({ code });

describe("Đăng nhập Google", () => {
  it("lần đầu: tạo tài khoản đã xác thực + danh mục mặc định; code chỉ đổi được 1 lần", async () => {
    const email = `g_${uniq()}@gmail.test`;
    mockProvider(googleRoutes({ sub: uniq(), email, email_verified: true, name: "Gà Con" }));

    const redirect = await runOAuth("google", { from: "/reports" });
    expect(redirect.origin + redirect.pathname).toBe("https://app.test/oauth/callback");
    expect(redirect.searchParams.get("from")).toBe("/reports");
    const code = redirect.searchParams.get("code");
    expect(code).toMatch(/^[0-9a-f]{64}$/);
    expect(redirect.search).not.toMatch(/accessToken|refreshToken/);

    const first = await exchange(code);
    expect(first.status).toBe(200);
    expect(first.body.data.accessToken).toBeTruthy();
    expect(first.headers["set-cookie"].some((c) => c.startsWith("refreshToken="))).toBe(true);
    expect((await exchange(code)).status).toBe(400);

    const user = await User.findOne({ where: { email } });
    expect(user.isVerified).toBe(true);
    expect(user.displayName).toBe("Gà Con");
    expect(await Category.count({ where: { userId: user.id } })).toBeGreaterThan(0);
  });

  it("email Google chưa xác thực không đăng nhập được vào tài khoản sẵn có cùng email", async () => {
    const { user } = await createUser();
    mockProvider(googleRoutes({ sub: uniq(), email: user.email, email_verified: false }));
    const redirect = await runOAuth("google");
    expect(redirect.searchParams.get("code")).toBeNull();
    expect(redirect.searchParams.get("error")).toMatch(/chưa được xác thực/);
    expect(await RefreshToken.count({ where: { userId: user.id } })).toBe(0);
  });

  it("tài khoản bật 2FA: OAuth không bỏ qua bước nhập mã", async () => {
    const secret = new OTPAuth.Secret({ size: 20 }).base32;
    const { user } = await createUser({ twoFactorEnabled: true, twoFactorSecret: secret });
    mockProvider(googleRoutes({ sub: uniq(), email: user.email, email_verified: true }));
    const redirect = await runOAuth("google");
    const res = await exchange(redirect.searchParams.get("code"));
    expect(res.status).toBe(200);
    expect(res.body.data.requires2FA).toBe(true);
    expect(res.body.data.twoFactorToken).toBeTruthy();
    expect(res.body.data.accessToken).toBeUndefined();
    expect(res.headers["set-cookie"]?.some((c) => c.startsWith("refreshToken=")) ?? false).toBe(false);
  });

  it("nhà cung cấp từ chối code -> quay về trang báo lỗi, không tạo phiên", async () => {
    mockProvider(googleRoutes({}, { error: "invalid_grant", error_description: "Bad Request" }));
    const redirect = await runOAuth("google");
    expect(redirect.searchParams.get("error")).toMatch(/invalid_grant|Bad Request/);
    expect(redirect.searchParams.get("code")).toBeNull();
  });
});

describe("Đăng nhập GitHub", () => {
  it("chỉ dùng email đã xác thực: email chưa xác thực trùng tài khoản khác không bị chiếm", async () => {
    const { user: victim } = await createUser();
    const githubId = Math.floor(Math.random() * 1e9);
    mockProvider({
      "https://github.com/login/oauth/access_token": () => json(200, { access_token: "gh-token" }),
      "https://api.github.com/user/emails": () => json(200, [{ email: victim.email, primary: true, verified: false }]),
      "https://api.github.com/user": () => json(200, { id: githubId, login: "attacker", email: null }),
    });
    const redirect = await runOAuth("github");
    expect((await exchange(redirect.searchParams.get("code"))).status).toBe(200);

    expect(await RefreshToken.count({ where: { userId: victim.id } })).toBe(0);
    const created = await User.findOne({ where: { email: `github_${githubId}@oauth.local` } });
    expect(created).not.toBeNull();
  });
});
