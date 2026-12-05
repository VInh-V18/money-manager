/**
 * Kiem thu tich hop (API + MySQL that): Bao mat xac thuc.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/auth-security.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import jwt from "jsonwebtoken";
import { api, createUser } from "../helpers/factory.js";
import { sequelize } from "../../src/models/index.js";

afterAll(() => sequelize.close());

describe("Bảo mật xác thực", () => {
  it("/api/auth/me không lộ twoFactorSecret hay hashedPassword", async () => {
    const { user, auth } = await createUser({ twoFactorSecret: "JBSWY3DPEHPK3PXP", twoFactorEnabled: true });
    const res = await api().get("/api/auth/me").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data.user.id).toBe(user.id);
    expect(res.body.data.user).not.toHaveProperty("twoFactorSecret");
    expect(res.body.data.user).not.toHaveProperty("hashedPassword");
    expect(JSON.stringify(res.body)).not.toContain("JBSWY3DPEHPK3PXP");
  });

  it("toJSON của User luôn bỏ trường bí mật", async () => {
    const { user } = await createUser({ twoFactorSecret: "SECRET" });
    const json = user.toJSON();
    expect(json.twoFactorSecret).toBeUndefined();
    expect(json.hashedPassword).toBeUndefined();
    expect(user.twoFactorSecret).toBe("SECRET"); // vẫn đọc được trong server
  });

  it("access token cấp trước khi đổi mật khẩu bị từ chối", async () => {
    const { user } = await createUser();
    const oldToken = jwt.sign(
      { id: user.id, iat: Math.floor(Date.now() / 1000) - 600 },
      process.env.JWT_ACCESS_SECRET
    );
    await user.update({ passwordChangedAt: new Date() });
    const res = await api().get("/api/auth/me").set("Authorization", `Bearer ${oldToken}`);
    expect(res.status).toBe(401);

    const fresh = jwt.sign({ id: user.id }, process.env.JWT_ACCESS_SECRET);
    expect((await api().get("/api/auth/me").set("Authorization", `Bearer ${fresh}`)).status).toBe(200);
  });

  it("thiếu token hoặc token sai chữ ký -> 401", async () => {
    expect((await api().get("/api/wallets")).status).toBe(401);
    const forged = jwt.sign({ id: 1 }, "wrong-secret");
    expect((await api().get("/api/wallets").set("Authorization", `Bearer ${forged}`)).status).toBe(401);
  });

  it("health check", async () => {
    const res = await api().get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("ok");
  });
});
