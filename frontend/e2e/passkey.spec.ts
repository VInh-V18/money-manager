/** E2E passkey: them passkey trong Cai dat (authenticator ao cua Chrome qua CDP) roi dang nhap lai chi bang passkey. */

import { expect, test } from "./fixtures";
import { signInViaUi, signUpViaApi } from "./helpers";

test("thêm passkey trong Cài đặt rồi đăng nhập lại chỉ bằng passkey (không mật khẩu)", async ({ page }) => {
  // Authenticator ao cua Chrome (van tay / khuon mat gia lap, luon xac minh nguoi dung)
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  const account = await signUpViaApi(page.request);
  await signInViaUi(page, account.username);
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/settings");
  await page.getByRole("button", { name: "Thêm passkey" }).click();
  await expect(page.getByRole("list", { name: "Danh sách passkey" }).getByText(/Chrome/)).toBeVisible();

  // "thiet bi moi": khong con phien (cookie refresh) nao
  await page.context().clearCookies();
  await page.goto("/signin");
  await page.getByRole("button", { name: /Passkey/ }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(account.displayName).first()).toBeVisible();

  // lich su dang nhap ghi nhan passkey
  await page.goto("/settings");
  await expect(page.getByText(/PASSKEY_SUCCESS|Passkey thành công/).first()).toBeVisible();
});
