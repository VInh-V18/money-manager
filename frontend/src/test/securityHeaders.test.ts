// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRODUCTION_CSP, PRODUCTION_HEADERS, previewHeaders } from "../../securityHeaders";

const root = new URL("../../", import.meta.url);

describe("Header bảo mật frontend", () => {
  it("vercel.json khớp đúng bộ header production", () => {
    const vercel = JSON.parse(readFileSync(new URL("vercel.json", root), "utf8"));
    const all = vercel.headers.find((h: { source: string }) => h.source === "/(.*)").headers as Array<{ key: string; value: string }>;
    expect(Object.fromEntries(all.map((h) => [h.key, h.value]))).toEqual(PRODUCTION_HEADERS);
  });

  it("nginx.conf (bản Docker) gửi cùng các header", () => {
    const nginx = readFileSync(new URL("nginx.conf", root), "utf8");
    for (const [key, value] of Object.entries(PRODUCTION_HEADERS)) {
      expect(nginx).toContain(`add_header ${key} "${value}" always;`);
    }
  });

  it("CSP chặn script inline/ngoài, cho micro/camera của chính app", () => {
    expect(PRODUCTION_CSP).toContain("script-src 'self';");
    expect(PRODUCTION_CSP).not.toMatch(/script-src[^;]*unsafe/);
    expect(PRODUCTION_CSP).toContain("frame-ancestors 'none'");
    expect(PRODUCTION_HEADERS["Permissions-Policy"]).toContain("microphone=(self)");
    // ban preview (E2E) chi noi them localhost cho API
    expect(previewHeaders()["Content-Security-Policy"]).toContain("connect-src 'self' https: wss: http://localhost:*");
  });
});
