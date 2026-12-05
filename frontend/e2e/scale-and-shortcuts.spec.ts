/** E2E: danh sach giao dich dai tai them bang cursor (khong trung / sot); duong dan phim tat ?quickAdd=voice va ?new=1. */

import { expect, test } from "./fixtures";
import { API_URL, apiToken, signInViaUi, signUpViaApi } from "./helpers";

test("danh sách giao dịch dài: tải thêm bằng cursor, không trùng / sót", async ({ page, request }) => {
  const account = await signUpViaApi(request);
  const token = await apiToken(request, account.email);
  const headers = { Authorization: `Bearer ${token}` };
  const d = new Date();
  // Ngay hom nay theo gio may (dinh dang YYYY-MM-DD)
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const wallet = await request.post(`${API_URL}/wallets`, { headers, data: { name: "Ví nhiều GD", type: "cash", initialBalance: 50_000_000 } });
  const walletId = (await wallet.json()).data.wallet.id;
  for (let i = 1; i <= 25; i += 1) {
    const res = await request.post(`${API_URL}/transactions`, {
      headers,
      data: { type: "expense", amount: 1000 * i, walletId, description: `Khoản số ${i}`, transactionDate: today },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  }

  await signInViaUi(page, account.email);
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/transactions");
  await expect(page.getByText("Đang hiện 20 / 25 giao dịch")).toBeVisible();
  // cuon toi cuoi (tu tai them) hoac bam nut
  const more = page.getByRole("button", { name: "Tải thêm" });
  if (await more.isVisible()) await more.click();
  await expect(page.getByText("Đang hiện 25 / 25 giao dịch")).toBeVisible();
  await expect(page.getByRole("button", { name: "Tải thêm" })).toBeHidden();
  await expect(page.getByText("Khoản số 1", { exact: true })).toBeVisible();
});

test("phím tắt PWA / widget: /?quickAdd=voice mở ghi nhanh, /transactions?new=1 mở form", async ({ page, request }) => {
  const account = await signUpViaApi(request);
  await signInViaUi(page, account.email);
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/?quickAdd=voice");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page).not.toHaveURL(/quickAdd/);
  await page.keyboard.press("Escape");
  await page.goto("/transactions?new=1");
  await expect(page.getByRole("dialog").getByPlaceholder("VD: Ăn trưa, đổ xăng...")).toBeVisible();
});
