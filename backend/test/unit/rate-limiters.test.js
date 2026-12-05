/**
 * Kiem thu don vi (unit, ham thuan; bo test van can DB vi global-setup tao schema): createRateLimiter.
 */

import { describe, it, expect } from "vitest";
import express from "express";
import request from "supertest";
import { MINUTE, byUserOrIp, createRateLimiter, isReadRequest } from "../../src/middlewares/rateLimiters.js";

const appWith = (limiter, user) => {
  const app = express();
  app.use((req, _res, next) => {
    if (user) req.user = user;
    next();
  });
  app.use(limiter);
  app.all("/x", (_req, res) => res.json({ ok: true }));
  return app;
};

describe("createRateLimiter", () => {
  it("vượt hạn mức -> 429 với body chuẩn API và header RateLimit", async () => {
    const app = appWith(createRateLimiter({ name: "t1", windowMs: MINUTE, limit: 2, message: "Chậm lại", enabledInTest: true }));
    expect((await request(app).get("/x")).status).toBe(200);
    const second = await request(app).get("/x");
    expect(second.headers["ratelimit-limit"]).toBe("2");
    const blocked = await request(app).get("/x");
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ success: false, message: "Chậm lại" });
    expect(blocked.headers["x-ratelimit-limit"]).toBeUndefined();
  });

  it("mặc định tắt khi NODE_ENV=test", async () => {
    const app = appWith(createRateLimiter({ name: "t2", windowMs: MINUTE, limit: 1 }));
    for (let i = 0; i < 3; i += 1) expect((await request(app).get("/x")).status).toBe(200);
  });

  it("đếm riêng theo key và tôn trọng skip", async () => {
    const limiter = createRateLimiter({
      name: "t3",
      windowMs: MINUTE,
      limit: 1,
      key: byUserOrIp,
      skip: isReadRequest,
      enabledInTest: true,
    });
    const alice = appWith(limiter, { id: 1 });
    const bob = appWith(limiter, { id: 2 });
    expect((await request(alice).post("/x")).status).toBe(200);
    expect((await request(alice).post("/x")).status).toBe(429);
    expect((await request(bob).post("/x")).status).toBe(200);
    // GET bi skip -> khong dem
    expect((await request(alice).get("/x")).status).toBe(200);
  });
});
