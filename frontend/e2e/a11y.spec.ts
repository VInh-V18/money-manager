/** E2E tro nang (axe-core): trang dang nhap / dang ky, cac trang chinh (giao dien sang va toi), form trong hop thoai. */

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { signInViaUi, signUpViaApi } from "./helpers";

/**
 * Kiem tra tro nang (axe-core, WCAG 2.1 A/AA) tren cac trang chinh, ca giao dien sang va toi.
 * Loi muc "serious" / "critical" lam test that bai; muc thap hon chi in ra de theo doi.
 */
const PAGES = [
  { path: "/", name: "Tổng quan" },
  { path: "/transactions", name: "Giao dịch" },
  { path: "/wallets", name: "Ví" },
  { path: "/categories", name: "Danh mục" },
  { path: "/budgets", name: "Ngân sách" },
  { path: "/debts", name: "Nợ" },
  { path: "/net-worth", name: "Tài sản ròng" },
  { path: "/reports", name: "Báo cáo" },
  { path: "/settings", name: "Cài đặt" },
];

const audit = async (page: Page, label: string) => {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    // bieu do recharts ve SVG khong co nhan van ban cho tung diem - da co role=img + nhan tong quat
    .exclude(".recharts-wrapper")
    .analyze();
  const blocking = result.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  const minor = result.violations.filter((v) => !blocking.includes(v));
  if (minor.length) console.log(`[a11y] ${label}: ${minor.map((v) => `${v.id}(${v.nodes.length})`).join(", ")}`);
  const report = blocking.map((v) => `${v.id} [${v.impact}] ${v.help}\n  ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join("\n  ")}`);
  expect(report, `${label}: vi phạm trợ năng nghiêm trọng`).toEqual([]);
};

test("trang đăng nhập / đăng ký đạt chuẩn trợ năng", async ({ page }) => {
  await page.goto("/signin");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await audit(page, "Đăng nhập");
  await page.goto("/signup");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await audit(page, "Đăng ký");
});

for (const theme of ["light", "dark"] as const) {
  test(`các trang chính đạt chuẩn trợ năng (giao diện ${theme === "light" ? "sáng" : "tối"})`, async ({ page, request }) => {
    test.setTimeout(180_000);
    // giao dien luu trong localStorage (zustand persist) -> dat truoc khi app khoi dong
    await page.addInitScript((t) => localStorage.setItem("money-manager-theme", JSON.stringify({ state: { theme: t }, version: 0 })), theme);
    const account = await signUpViaApi(request);
    await signInViaUi(page, account.email);
    await expect(page).toHaveURL(/\/$/);
    for (const p of PAGES) {
      await page.goto(p.path);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("main")).toBeVisible();
      await audit(page, `${p.name} (${theme})`);
    }
  });
}

test("form trong hộp thoại: mọi ô nhập có nhãn, bảng màu / icon có tên", async ({ page, request }) => {
  const account = await signUpViaApi(request);
  await signInViaUi(page, account.email);
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/goals");
  await page.getByRole("button", { name: "Thêm mục tiêu" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // FormField noi nhan voi o nhap -> tim duoc o nhap theo nhan
  await expect(dialog.getByLabel("Tên")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Màu #3B82F6" })).toHaveAttribute("aria-pressed", "true");
  await audit(page, "Form mục tiêu");

  await page.goto("/transactions");
  await page.getByRole("button", { name: "Bộ lọc" }).click();
  await expect(page.getByLabel("Từ ngày")).toBeVisible();
  await audit(page, "Bộ lọc giao dịch");

  await page.getByRole("button", { name: "Thêm giao dịch" }).first().click();
  const txDialog = page.getByRole("dialog");
  await expect(txDialog.getByLabel(/Số tiền/)).toBeVisible();
  await audit(page, "Form giao dịch");
  await page.keyboard.press("Escape");

  await page.goto("/wallets");
  await page.getByRole("button", { name: "Thêm ví" }).click();
  await expect(page.getByRole("dialog").getByLabel("Số dư ban đầu")).toBeVisible();
  await audit(page, "Form ví");
});
