/**
 * Kiem thu don vi (unit, ham thuan; bo test van can DB vi global-setup tao schema): TLS toi MySQL (DB_SSL_CA).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, afterEach } from "vitest";
import env from "../../src/config/env.js";
import { dbSslOptions, readDbCa } from "../../src/config/database.js";

const PEM = "-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIUabc\n-----END CERTIFICATE-----\n";

describe("TLS tới MySQL (DB_SSL_CA)", () => {
  const original = { DB_SSL: env.DB_SSL, DB_SSL_CA: env.DB_SSL_CA };
  afterEach(() => Object.assign(env, original));

  it("đọc CA từ PEM (kể cả \\n viết tắt), base64 hoặc file", () => {
    expect(readDbCa(PEM)).toBe(PEM);
    expect(readDbCa(PEM.replace(/\n/g, "\\n"))).toBe(PEM);
    expect(readDbCa(Buffer.from(PEM).toString("base64"))).toBe(PEM);
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ca-")), "ca.pem");
    fs.writeFileSync(file, PEM);
    expect(readDbCa(file)).toBe(PEM);
    expect(readDbCa("")).toBeNull();
    expect(() => readDbCa("không-phải-chứng-chỉ")).toThrow(/DB_SSL_CA/);
  });

  it("có CA -> xác minh chứng chỉ máy chủ; không có -> chỉ mã hoá; tắt SSL -> không cấu hình", () => {
    Object.assign(env, { DB_SSL: "true", DB_SSL_CA: PEM });
    expect(dbSslOptions()).toEqual({ dialectOptions: { ssl: { ca: PEM, rejectUnauthorized: true } } });
    Object.assign(env, { DB_SSL: "true", DB_SSL_CA: "" });
    expect(dbSslOptions()).toEqual({ dialectOptions: { ssl: { rejectUnauthorized: false } } });
    Object.assign(env, { DB_SSL: "false" });
    expect(dbSslOptions()).toEqual({});
  });
});
