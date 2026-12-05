/**
 * E2E luong chinh: dang ky -> dang nhap -> tao vi -> them giao dich -> so du va bao cao dung;
 * dang nhap tai khoan bat 2FA phai qua buoc ma TOTP; trang can dang nhap chuyen ve /signin.
 */

import { expect, test } from "./fixtures";
import { PASSWORD, enable2FAViaApi, newAccount, pickOption, signInViaUi, signUpViaApi, totpNow } from "./helpers";

test("đăng ký → đăng nhập → tạo ví → thêm giao dịch → số dư và báo cáo cập nhật", async ({ page }) => {
  const account = newAccount();

  // Dang ky qua giao dien (khong bat xac thuc email o moi truong E2E)
  await page.goto("/signup");
  await page.getByLabel("Họ tên").fill(account.displayName);
  await page.getByLabel("Username").fill(account.username);
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Đăng ký", exact: true }).click();
  await expect(page).toHaveURL(/\/signin/);

  await signInViaUi(page, account.email);
  await expect(page).toHaveURL(/\/$/);

  // Tao vi 2.000.000
  await page.goto("/wallets");
  await page.getByRole("button", { name: "Thêm ví" }).click();
  const walletDialog = page.getByRole("dialog");
  await walletDialog.getByPlaceholder("VD: Ví tiền mặt, Vietcombank...").fill("Ví E2E");
  await walletDialog.getByPlaceholder("0").first().fill("2000000");
  await walletDialog.getByRole("button", { name: "Tạo ví" }).click();
  await expect(walletDialog).toBeHidden();
  await expect(page.getByText("Ví E2E")).toBeVisible();

  // Them giao dich chi 45.000
  await page.goto("/transactions");
  await page.getByRole("button", { name: "Thêm giao dịch" }).first().click();
  const txDialog = page.getByRole("dialog");
  await txDialog.getByPlaceholder("0").first().fill("45000");
  // vi dau tien duoc chon san; neu chua thi chon "Ví E2E"
  const walletTrigger = txDialog.getByRole("combobox").first();
  if (!(await walletTrigger.textContent())?.includes("Ví E2E")) await pickOption(page, "Chọn ví", /Ví E2E/);
  const categoryTrigger = txDialog.getByRole("combobox").filter({ hasText: "Chọn danh mục" });
  if (await categoryTrigger.count()) {
    await categoryTrigger.click();
    await page.getByRole("option").first().click();
  }
  await txDialog.getByPlaceholder("VD: Ăn trưa, đổ xăng...").fill("Phở bò E2E");
  await txDialog.getByRole("button", { name: "Lưu" }).click();
  await expect(txDialog).toBeHidden();
  await expect(page.getByText("Phở bò E2E").first()).toBeVisible();

  // So du vi giam dung
  await page.goto("/wallets");
  await expect(page.getByText(/1\.955\.000/).first()).toBeVisible();

  // Bao cao co khoan chi
  await page.goto("/reports");
  await expect(page.getByText(/45\.000/).first()).toBeVisible();
});

test("đăng nhập tài khoản bật 2FA phải qua bước mã TOTP", async ({ page, request }) => {
  const account = await signUpViaApi(request);
  const secret = await enable2FAViaApi(request, account.email);

  await signInViaUi(page, account.username);
  const code = page.getByLabel("Mã xác thực");
  await expect(code).toBeVisible();

  // ma sai -> van o buoc 2FA
  await code.fill("000000");
  await page.getByRole("button", { name: /Xác (thực|nhận)/ }).click();
  await expect(page.getByLabel("Mã xác thực")).toBeVisible();
  await expect(page).toHaveURL(/\/signin/);

  // ma dung (buoc thoi gian ke tiep de khong trung ma vua dung khi bat 2FA)
  await page.getByLabel("Mã xác thực").fill(totpNow(secret, 1));
  await page.getByRole("button", { name: /Xác (thực|nhận)/ }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(account.displayName).first()).toBeVisible();
});

test("trang được bảo vệ chuyển về đăng nhập khi chưa có phiên", async ({ page }) => {
  await page.goto("/transactions");
  await expect(page).toHaveURL(/\/signin/);
});
