import { expect, type APIRequestContext, type Page } from "@playwright/test";
import * as OTPAuth from "otpauth";

export const API_URL = `http://localhost:${process.env.E2E_API_PORT || 5055}/api`;
export const PASSWORD = "E2e@Pass123";

export const uniqueId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export interface TestAccount {
  username: string;
  email: string;
  displayName: string;
}

export const newAccount = (): TestAccount => {
  const id = uniqueId();
  return { username: `e2e_${id}`, email: `e2e_${id}@test.local`, displayName: `E2E ${id}` };
};

/** Tao tai khoan qua API (nhanh hon UI cho cac kich ban khong kiem tra dang ky) */
export const signUpViaApi = async (request: APIRequestContext, account = newAccount()) => {
  const res = await request.post(`${API_URL}/auth/signup`, { data: { ...account, password: PASSWORD } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return account;
};

export const apiToken = async (request: APIRequestContext, identifier: string) => {
  const res = await request.post(`${API_URL}/auth/signin`, { data: { identifier, password: PASSWORD } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()).data.accessToken as string;
};

/** Bat 2FA bang API, tra ve secret de sinh ma TOTP nhu app Authenticator */
export const enable2FAViaApi = async (request: APIRequestContext, identifier: string) => {
  const token = await apiToken(request, identifier);
  const headers = { Authorization: `Bearer ${token}` };
  const setup = await request.get(`${API_URL}/auth/2fa/setup`, { headers });
  expect(setup.ok(), await setup.text()).toBeTruthy();
  const secret = (await setup.json()).data.secret as string;
  const enable = await request.post(`${API_URL}/auth/2fa/enable`, { headers, data: { token: totpNow(secret) } });
  expect(enable.ok(), await enable.text()).toBeTruthy();
  return secret;
};

export const totpNow = (secret: string, offsetSteps = 0) =>
  new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30, algorithm: "SHA1" }).generate({
    timestamp: Date.now() + offsetSteps * 30_000,
  });

export const signInViaUi = async (page: Page, identifier: string, password = PASSWORD) => {
  await page.goto("/signin");
  await page.getByLabel("Email hoặc Username").fill(identifier);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
};

/** Chon 1 muc trong Radix Select co placeholder cho truoc */
export const pickOption = async (page: Page, trigger: string, option: string | RegExp) => {
  await page.getByRole("combobox").filter({ hasText: trigger }).click();
  await page.getByRole("option", { name: option }).first().click();
};
