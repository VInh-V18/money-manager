import { test as base, expect } from "@playwright/test";

/**
 * Moi test E2E chay duoi CSP production (vite preview gui cung header voi Vercel):
 * trinh duyet bao vi pham CSP -> test that bai, khong de lot len production.
 */
export const test = base.extend<{ cspGuard: string[] }>({
  cspGuard: [
    async ({ page }, use) => {
      const violations: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error" && /Content Security Policy/i.test(msg.text())) violations.push(msg.text());
      });
      await use(violations);
      expect(violations, "Trình duyệt báo vi phạm CSP").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
