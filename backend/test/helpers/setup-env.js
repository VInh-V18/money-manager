// Chay TRUOC moi file test (truoc khi src/config/env.js duoc import)
const defaults = {
  NODE_ENV: "test",
  TZ: "Asia/Ho_Chi_Minh",
  DB_HOST: "127.0.0.1",
  DB_PORT: "3306",
  DB_NAME: "money_manager_test",
  DB_USER: "root",
  DB_PASSWORD: "",
  JWT_ACCESS_SECRET: "test-access-secret-0123456789abcdef0123456789abcdef",
  JWT_REFRESH_SECRET: "test-refresh-secret-0123456789abcdef0123456789abcdef",
  JWT_2FA_SECRET: "test-2fa-secret-0123456789abcdef0123456789abcdef",
  REDIS_URL: "",
  GEMINI_API_KEY: "",
  MAIL_USER: "",
  MAIL_PASS: "",
  LOG_TO_FILE: "false",
};

for (const [key, value] of Object.entries(defaults)) {
  if (process.env[key] === undefined) process.env[key] = value;
}
// Luon chay o che do test, khong bao gio tro vao DB that
process.env.NODE_ENV = "test";
if (!/test/i.test(process.env.DB_NAME)) {
  throw new Error(`DB_NAME="${process.env.DB_NAME}" không phải DB test — dừng để tránh xoá dữ liệu thật`);
}
