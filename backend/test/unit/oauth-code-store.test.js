/**
 * Code OAuth dung 1 lan voi Redis that (chay khi co REDIS_TEST_URL, CI co service Redis).
 * Gia lap 2 instance: instance B doi code bang Redis -> instance A khong duoc doi lai tu ban trong RAM.
 */
import { once } from "node:events";
import { describe, it, expect, beforeAll, afterAll } from "vitest";

const url = process.env.REDIS_TEST_URL;

describe.skipIf(!url)("Code OAuth dùng 1 lần (Redis thật)", () => {
  let store;
  let cache;
  let closeRedis;

  beforeAll(async () => {
    process.env.REDIS_URL = url;
    const redis = await import("../../src/libs/redis.js");
    ({ cache, closeRedis } = redis);
    store = await import("../../src/utils/oauthCodeStore.js");
    // enableOfflineQueue=false: lenh gui truoc khi ket noi xong se loi -> cho san sang
    const client = redis.getRedisClient();
    if (client.status !== "ready") await once(client, "ready");
  });
  afterAll(async () => {
    await closeRedis?.();
    process.env.REDIS_URL = "";
  });

  it("đổi đồng thời 5 lần chỉ 1 lần thành công", async () => {
    const code = await store.createOAuthCode({ accessToken: "a", refreshToken: "r" });
    const results = await Promise.all(Array.from({ length: 5 }, () => store.consumeOAuthCode(code)));
    expect(results.filter(Boolean)).toEqual([{ accessToken: "a", refreshToken: "r" }]);
  });

  it("đã lưu Redis thì không giữ bản sao trong RAM (tránh đổi lại ở instance khác)", async () => {
    const code = await store.createOAuthCode({ accessToken: "x" });
    expect(await cache.take(`oauth_code:${code}`)).toEqual({ accessToken: "x" }); // "instance khac" da doi
    expect(await store.consumeOAuthCode(code)).toBeNull();
  });
});
