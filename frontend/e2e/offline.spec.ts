/** E2E che do offline: mat mang khi luu giao dich -> vao hang doi tren may -> co mang tu dong bo, server chi co 1 giao dich. */

import { expect, test } from "./fixtures";
import { API_URL, apiToken, signInViaUi, signUpViaApi } from "./helpers";

test("mất mạng khi đang nhập: giao dịch vào hàng đợi rồi tự đồng bộ khi có mạng", async ({ page, context, request }) => {
  const account = await signUpViaApi(request);
  const token = await apiToken(request, account.email);
  const wallet = await request.post(`${API_URL}/wallets`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: "Ví offline", type: "cash", initialBalance: 500000 },
  });
  expect(wallet.ok()).toBeTruthy();

  await signInViaUi(page, account.email);
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/transactions");
  await page.getByRole("button", { name: "Thêm giao dịch" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("0").first().fill("32000");
  await dialog.getByPlaceholder("VD: Ăn trưa, đổ xăng...").fill("Bánh mì lúc mất mạng");

  // Ngat mang ngay truoc khi bam Luu
  await context.setOffline(true);
  await dialog.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByText(/sẽ tự đồng bộ khi có mạng/)).toBeVisible();
  const indicator = page.getByRole("button", { name: /Ngoại tuyến|Chờ đồng bộ/ });
  await expect(indicator).toContainText("1");

  await context.setOffline(false);
  await expect(page.getByText(/Đã đồng bộ 1 giao dịch/)).toBeVisible({ timeout: 20_000 });
  await expect(indicator).toBeHidden();

  // server co dung 1 giao dich (idempotency key chong gui trung)
  const list = await request.get(`${API_URL}/transactions?search=${encodeURIComponent("Bánh mì")}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await list.json();
  const items = body.data.items ?? body.data.transactions;
  expect(items).toHaveLength(1);
});
