/**
 * Kiem thu tich hop (API + MySQL that): Passkey (WebAuthn).
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/passkeys.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { api, createUser } from "../helpers/factory.js";
import { createSoftAuthenticator } from "../helpers/softAuthenticator.js";
import { sequelize, LoginHistory, Passkey, User } from "../../src/models/index.js";

afterAll(() => sequelize.close());

const registerPasskey = async (auth, authenticator, name = "Laptop") => {
  const start = await api().post("/api/auth/passkeys/register/options").set(auth);
  expect(start.status).toBe(200);
  const { challengeId, options } = start.body.data;
  const res = await api()
    .post("/api/auth/passkeys/register/verify")
    .set(auth)
    .send({ challengeId, response: authenticator.register(options), name });
  return { res, challengeId, options };
};

const loginWithPasskey = async (authenticator, opts) => {
  const start = await api().post("/api/auth/passkeys/login/options");
  expect(start.status).toBe(200);
  const { challengeId, options } = start.body.data;
  return api().post("/api/auth/passkeys/login/verify").send({ challengeId, response: authenticator.authenticate(options, opts) });
};

describe("Passkey (WebAuthn)", () => {
  it("thêm passkey: yêu cầu xác minh người dùng + passkey có thể tự nhận diện; challenge chỉ dùng 1 lần", async () => {
    const { user, auth } = await createUser();
    const key = createSoftAuthenticator();
    const { res, challengeId, options } = await registerPasskey(auth, key);
    expect(options.rp.id).toBe("localhost");
    expect(options.authenticatorSelection).toMatchObject({ residentKey: "required", userVerification: "required" });
    expect(res.status).toBe(200);
    expect(res.body.data.passkey).toMatchObject({ name: "Laptop" });

    const again = await api().post("/api/auth/passkeys/register/verify").set(auth).send({ challengeId, response: key.register(options) });
    expect(again.status).toBe(400);

    const list = await api().get("/api/auth/passkeys").set(auth);
    expect(list.body.data.items).toHaveLength(1);
    const stored = await Passkey.findOne({ where: { userId: user.id } });
    expect(stored.credentialId).toBe(key.credentialId);

    // lan them tiep theo: trinh duyet duoc bao tranh tao trung tren cung thiet bi
    const next = await api().post("/api/auth/passkeys/register/options").set(auth);
    expect(next.body.data.options.excludeCredentials).toEqual([expect.objectContaining({ id: key.credentialId })]);
  });

  it("từ chối khi không xác minh người dùng hoặc sai origin", async () => {
    const { auth } = await createUser();
    const key = createSoftAuthenticator();
    for (const opts of [{ userVerified: false }, { originOverride: "https://evil.example" }]) {
      const start = await api().post("/api/auth/passkeys/register/options").set(auth);
      const { challengeId, options } = start.body.data;
      const res = await api().post("/api/auth/passkeys/register/verify").set(auth).send({ challengeId, response: key.register(options, opts) });
      expect(res.status).toBe(400);
    }
  });

  it("đăng nhập bằng passkey: không cần mật khẩu/TOTP, có phiên + refresh cookie, ghi lịch sử", async () => {
    const { user, auth } = await createUser();
    await User.update({ twoFactorEnabled: true }, { where: { id: user.id } });
    const key = createSoftAuthenticator();
    await registerPasskey(auth, key);

    const res = await loginWithPasskey(key);
    expect(res.status).toBe(200);
    expect(res.body.data.user.id).toBe(user.id);
    expect((res.headers["set-cookie"] || []).some((c) => c.startsWith("refreshToken="))).toBe(true);
    const me = await api().get("/api/auth/me").set("Authorization", `Bearer ${res.body.data.accessToken}`);
    expect(me.status).toBe(200);
    expect(await LoginHistory.count({ where: { userId: user.id, status: "PASSKEY_SUCCESS" } })).toBe(1);
    expect((await Passkey.findOne({ where: { userId: user.id } })).lastUsedAt).not.toBeNull();
  });

  it("chặn chữ ký giả, authenticator bị nhân bản (counter lùi), sai origin, passkey lạ", async () => {
    const { user, auth } = await createUser();
    const key = createSoftAuthenticator();
    await registerPasskey(auth, key);
    expect((await loginWithPasskey(key)).status).toBe(200); // counter 1
    expect((await loginWithPasskey(key)).status).toBe(200); // counter 2

    expect((await loginWithPasskey(key, { counter: 1 })).status).toBe(401);
    expect((await loginWithPasskey(key, { originOverride: "https://evil.example" })).status).toBe(401);
    expect((await loginWithPasskey(key, { userVerified: false })).status).toBe(401);
    expect((await loginWithPasskey(createSoftAuthenticator())).status).toBe(401);

    // cung credential id nhung khoa khac (gia mao) -> chu ky sai
    const impostor = createSoftAuthenticator();
    const start = await api().post("/api/auth/passkeys/login/options");
    const forged = impostor.authenticate(start.body.data.options, { counter: 99 });
    forged.id = key.credentialId;
    forged.rawId = key.credentialId;
    const res = await api().post("/api/auth/passkeys/login/verify").send({ challengeId: start.body.data.challengeId, response: forged });
    expect(res.status).toBe(401);
    expect(await LoginHistory.count({ where: { userId: user.id, status: "PASSKEY_FAILED" } })).toBeGreaterThanOrEqual(4);
  });

  it("đổi tên, xoá; không đụng được passkey của người khác; passkey đã xoá không đăng nhập được", async () => {
    const { auth } = await createUser();
    const other = await createUser();
    const key = createSoftAuthenticator();
    const { res } = await registerPasskey(auth, key);
    const id = res.body.data.passkey.id;

    expect((await api().patch(`/api/auth/passkeys/${id}`).set(auth).send({ name: "iPhone" })).body.data.passkey.name).toBe("iPhone");
    expect((await api().delete(`/api/auth/passkeys/${id}`).set(other.auth)).status).toBe(404);
    expect((await api().delete(`/api/auth/passkeys/${id}`).set(auth)).status).toBe(200);
    expect((await loginWithPasskey(key)).status).toBe(401);
  });
});
