/**
 * Kiem thu don vi (unit, ham thuan; bo test van can DB vi global-setup tao schema): Mui gio ung dung.
 */

import { describe, it, expect } from "vitest";
import { execFileSync } from "child_process";
import path from "path";

const root = path.resolve(import.meta.dirname, "../..");

// Chay process rieng voi TZ=UTC (giong Render/Docker), gia lap 00:05 ngay 05/12 gio VN
const runWithServerTz = (serverTz) =>
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
      const Real = Date;
      const fixed = new Real("2026-12-04T17:05:00Z").getTime();
      globalThis.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed; } };
      await import(${JSON.stringify(path.join(root, "src/config/env.js"))});
      const { today, formatDate } = await import(${JSON.stringify(path.join(root, "src/utils/date.js"))});
      process.stdout.write(formatDate(today()));
      `,
    ],
    {
      env: { ...process.env, TZ: serverTz, APP_TIMEZONE: "", JWT_ACCESS_SECRET: "a", JWT_REFRESH_SECRET: "b" },
      cwd: root,
    }
  ).toString();

describe("Múi giờ ứng dụng", () => {
  it("server chạy UTC vẫn tính 'hôm nay' theo giờ Việt Nam", () => {
    expect(runWithServerTz("UTC")).toBe("2026-12-05");
    expect(runWithServerTz("America/New_York")).toBe("2026-12-05");
  });
});
