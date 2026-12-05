/**
 * Fixture dung chung cho moi file E2E: import { test, expect } tu day thay vi tu @playwright/test
 * de test nao cung tu kiem tra vi pham CSP.
 */

import { test as base, expect } from "@playwright/test";

/**
 * Moi test E2E chay duoi CSP production (vite preview gui cung header voi Vercel):
 * trinh duyet bao vi pham CSP -> test that bai, khong de lot len production.
 */
export const test = base.extend<{ cspGuard: string[] }>({
  cspGuard: [
    async ({ page }, use) => {
      const violations: string[] = [];
      // Gom loi CSP trinh duyet in ra console trong suot test
      page.on("console", (msg) => {
        if (msg.type() === "error" && /Content Security Policy/i.test(msg.text())) violations.push(msg.text());
      });
      // Chay test, xong thi kiem tra khong co vi pham nao
      await use(violations);
      expect(violations, "Trình duyệt báo vi phạm CSP").toEqual([]);
    },
    // auto: tu ap dung cho moi test, khong can khai bao
    { auto: true },
  ],
});

export { expect };
