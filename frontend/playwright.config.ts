import { defineConfig, devices } from "@playwright/test";

/**
 * E2E: chay backend that (MySQL) + ban build production cua frontend.
 *   npm run e2e               (CI: tu cai chromium bang `npx playwright install`)
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome npm run e2e   (dung Chrome co san)
 * DB rieng cho E2E: E2E_DB_NAME (mac dinh money_manager_e2e) - KHONG tro vao DB that.
 */
const API_PORT = Number(process.env.E2E_API_PORT || 5055);
const WEB_PORT = Number(process.env.E2E_WEB_PORT || 4173);
const API_URL = `http://localhost:${API_PORT}`;
const WEB_URL = `http://localhost:${WEB_PORT}`;
const dbName = process.env.E2E_DB_NAME || "money_manager_e2e";
// Chan chay nham vao DB that: E2E xoa / tao du lieu tuy y
if (!/e2e|test/i.test(dbName)) throw new Error(`E2E_DB_NAME="${dbName}" phải là DB thử nghiệm`);

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // Cac test dung chung 1 DB va 1 backend -> chay tuan tu cho on dinh
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: WEB_URL,
    locale: "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Playwright tu khoi dong 2 may chu truoc khi chay test: backend that va ban build frontend (vite preview, dung CSP production)
  webServer: [
    {
      command: "node src/server.js",
      cwd: "../backend",
      url: `${API_URL}/api/health/ready`,
      reuseExistingServer: !process.env.CI,
      timeout: 90_000,
      env: {
        NODE_ENV: "test",
        PORT: String(API_PORT),
        DB_HOST: process.env.E2E_DB_HOST || "127.0.0.1",
        DB_PORT: process.env.E2E_DB_PORT || "3306",
        DB_NAME: dbName,
        DB_USER: process.env.E2E_DB_USER || "root",
        DB_PASSWORD: process.env.E2E_DB_PASSWORD || "",
        JWT_ACCESS_SECRET: "e2e-access-secret-0123456789abcdef0123456789",
        JWT_REFRESH_SECRET: "e2e-refresh-secret-0123456789abcdef0123456789",
        JWT_2FA_SECRET: "e2e-2fa-secret-0123456789abcdef0123456789",
        CLIENT_URLS: `${WEB_URL},http://127.0.0.1:${WEB_PORT}`,
        CLIENT_URL: WEB_URL,
        API_PUBLIC_URL: API_URL,
        REQUIRE_EMAIL_VERIFICATION: "false",
        // Khong dung email / AI / Redis that trong E2E
        MAIL_USER: "",
        MAIL_PASS: "",
        GEMINI_API_KEY: "",
        REDIS_URL: "",
        LOG_LEVEL: "warn",
        LOG_TO_FILE: "false",
      },
    },
    {
      command: `npm run build && npx vite preview --port ${WEB_PORT} --strictPort`,
      url: WEB_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
      env: { VITE_API_URL: `${API_URL}/api`, VITE_BACKEND_URL: API_URL },
    },
  ],
});
