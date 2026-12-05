/**
 * Kiem thu tich hop (API + MySQL that): Dang xuat thiet bi co hieu luc ngay.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/session-revoke.test.js
 */

import http from "node:http";
import { describe, it, expect, afterAll, beforeAll } from "vitest";
import { io as ioClient } from "socket.io-client";
import { api, app } from "../helpers/factory.js";
import { initSocket, getIo } from "../../src/utils/socket.js";
import { sequelize, User } from "../../src/models/index.js";
import { hashPassword } from "../../src/utils/bcrypt.js";
import { signAccessToken } from "../../src/utils/jwt.js";
import { resetSessionCacheForTesting } from "../../src/services/sessionGuard.js";

const PASSWORD = "Matkhau@2026";
let server;
let baseUrl;

beforeAll(async () => {
  server = http.createServer(app);
  initSocket(server);
  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  getIo()?.close();
  await new Promise((resolve) => {
    server.close(resolve);
  });
  await sequelize.close();
});

const makeUser = async () => {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return User.create({ username: `s_${id}`, email: `s_${id}@test.local`, hashedPassword: await hashPassword(PASSWORD), displayName: "Phiên", isVerified: true });
};
const signIn = async (user, agent) => {
  const res = await api().post("/api/auth/signin").set("User-Agent", agent).send({ identifier: user.username, password: PASSWORD });
  const cookie = (res.headers["set-cookie"] || []).find((c) => c.startsWith("refreshToken=")).split(";")[0];
  return { token: res.body.data.accessToken, cookie };
};
const me = (token) => api().get("/api/auth/me").set("Authorization", `Bearer ${token}`);
const connect = (token) =>
  new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, { auth: { token }, transports: ["websocket"], reconnection: false });
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });

describe("Đăng xuất thiết bị có hiệu lực ngay", () => {
  it("access token của phiên bị thu hồi bị chặn ngay; socket của thiết bị đó bị ngắt và nhận session:revoked", async () => {
    const user = await makeUser();
    const laptop = await signIn(user, "Mozilla/5.0 (Windows NT 10.0) Chrome/130");
    const phone = await signIn(user, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari");
    expect((await me(phone.token)).status).toBe(200);

    const phoneSocket = await connect(phone.token);
    const laptopSocket = await connect(laptop.token);
    const revoked = new Promise((resolve) => {
      phoneSocket.once("session:revoked", resolve);
    });
    const disconnected = new Promise((resolve) => {
      phoneSocket.once("disconnect", resolve);
    });

    const sessions = await api().get("/api/auth/sessions").set("Authorization", `Bearer ${laptop.token}`).set("Cookie", laptop.cookie);
    const phoneSession = sessions.body.data.items.find((s) => !s.isCurrent);
    const del = await api().delete(`/api/auth/sessions/${phoneSession.id}`).set("Authorization", `Bearer ${laptop.token}`).set("Cookie", laptop.cookie);
    expect(del.status).toBe(200);

    expect(await revoked).toMatchObject({ reason: "revoked" });
    await disconnected;
    expect(laptopSocket.connected).toBe(true);

    const blocked = await me(phone.token);
    expect(blocked.status).toBe(401);
    expect(blocked.body.code).toBe("SESSION_REVOKED");
    expect((await me(laptop.token)).status).toBe(200);
    // khong the noi lai socket bang token cua phien da thu hoi
    await expect(connect(phone.token)).rejects.toThrow(/đăng xuất/);
    laptopSocket.close();
  });

  it("đăng xuất mọi thiết bị khác: chỉ phiên hiện tại còn dùng được", async () => {
    const user = await makeUser();
    const a = await signIn(user, "A");
    const b = await signIn(user, "B");
    const c = await signIn(user, "C");
    const res = await api().delete("/api/auth/sessions/others").set("Authorization", `Bearer ${a.token}`).set("Cookie", a.cookie);
    expect(res.status).toBe(200);
    expect((await me(a.token)).status).toBe(200);
    expect((await me(b.token)).status).toBe(401);
    expect((await me(c.token)).status).toBe(401);
  });

  it("token cũ không có sid (phát hành trước bản này) vẫn dùng được đến khi hết hạn", async () => {
    const user = await makeUser();
    resetSessionCacheForTesting();
    expect((await me(signAccessToken({ id: user.id }))).status).toBe(200);
  });
});
