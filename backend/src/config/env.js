/**
 * Doc va chuan hoa bien moi truong (.env) MOT lan cho toan backend.
 * Noi duy nhat doc process.env cho cau hinh: file khac `import env from "../config/env.js"`.
 * Thieu JWT_ACCESS_SECRET / JWT_REFRESH_SECRET thi dung khoi dong (khong dung gia tri mac dinh doan duoc).
 * Danh sach day du va y nghia tung bien: backend/.env.example.
 */

import crypto from "crypto";
import dotenv from "dotenv";
// Nap file .env (neu co) vao process.env; quiet: khong in thong bao
dotenv.config({ quiet: true });

/**
 * Mui gio nghiep vu cua ung dung. Moi phep tinh "hom nay", dau thang, han chi
 * co dinh... dung gio dia phuong cua process, nen phai co dinh o day thay vi
 * phu thuoc may chu (Render/Docker mac dinh UTC -> lech ngay tu 0h den 7h).
 * Node ap dung process.env.TZ ngay khi gan.
 */
export const APP_TIMEZONE = (process.env.APP_TIMEZONE || "Asia/Ho_Chi_Minh").trim();
process.env.TZ = APP_TIMEZONE;

// Doc 1 bien dang chuoi da cat khoang trang; rong thi dung fallback
const t = (key, fallback = "") =>
  (process.env[key] || fallback).trim();

// Cau hinh da ep kieu (so, boolean, mang). Dung env.X thay vi process.env.X.
const env = {
  APP_TIMEZONE,
  /** Origin duoc goi API/socket. Production chi dung CLIENT_URLS; dev them localhost. */
  get ALLOWED_ORIGINS() {
    const dev = this.NODE_ENV === "production" ? [] : ["http://localhost:5173", "http://127.0.0.1:5173"];
    return new Set([...this.CLIENT_URLS, ...dev]);
  },
  // ===== May chu / CORS =====
  PORT: Number(t("PORT")) || 5001,  // cong HTTP cua API
  NODE_ENV: t("NODE_ENV") || "development",  // development | test | production
  API_PUBLIC_URL: t("API_PUBLIC_URL"),  // dia chi cong khai cua API: link trong email, webhook, OAuth redirect
  CLIENT_URL: t("CLIENT_URL") || "http://localhost:5173",  // dia chi frontend chinh: link trong email, trang dich sau OAuth
  // Cac origin frontend duoc goi API (CORS, socket, passkey), cach nhau dau phay
  CLIENT_URLS: (t("CLIENT_URLS") || t("CLIENT_URL") || "http://localhost:5173,http://127.0.0.1:5173")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean),

  // ===== MySQL =====
  DB_HOST: t("DB_HOST") || "localhost",
  DB_PORT: Number(t("DB_PORT")) || 3306,
  DB_NAME: t("DB_NAME") || "money_manager",
  DB_USER: t("DB_USER") || "root",
  DB_PASSWORD: t("DB_PASSWORD"),
  DB_SSL: t("DB_SSL") || "false",  // "true": ket noi DB qua TLS
  /** CA cua MySQL de xac minh chung chi (PEM, base64 PEM hoac duong dan file) */
  DB_SSL_CA: t("DB_SSL_CA"),
  DB_SYNC_ALTER: t("DB_SYNC_ALTER") || "false",  // khong con tac dung: syncModels luon sync({ alter: false }), doi cot bang migration
  DB_SYNC_FORCE: t("DB_SYNC_FORCE") || "false",  // "true": XOA va tao lai moi bang - mat het du lieu

  // ===== Dang nhap (JWT) =====
  // No fallback — app must fail fast if these are missing
  JWT_ACCESS_SECRET: t("JWT_ACCESS_SECRET"),
  JWT_REFRESH_SECRET: t("JWT_REFRESH_SECRET"),
  // Separate secret for 2FA challenge tokens prevents token-confusion attacks
  // (a 2FA challenge token cannot be used as an access token)
  JWT_2FA_SECRET: t("JWT_2FA_SECRET"),
  JWT_ACCESS_EXPIRES_IN: t("JWT_ACCESS_EXPIRES_IN") || "15m",  // access token song ngan; het han thi frontend tu refresh
  JWT_REFRESH_EXPIRES_IN: t("JWT_REFRESH_EXPIRES_IN") || "7d",  // refresh token (cookie httpOnly) = do dai 1 phien dang nhap

  // ===== Email (SMTP) =====
  MAIL_HOST: t("MAIL_HOST") || "smtp.gmail.com",
  MAIL_PORT: Number(t("MAIL_PORT")) || 587,  // 465 = SSL, 587 = STARTTLS
  MAIL_USER: t("MAIL_USER"),  // tai khoan SMTP; de trong = khong gui email
  MAIL_PASS: t("MAIL_PASS"),  // mat khau ung dung (Gmail: App Password)
  MAIL_FROM_NAME: t("MAIL_FROM_NAME") || "Money Manager",
  // Bat buoc xac thuc email khi dang ky. Mac dinh: bat neu da cau hinh SMTP.
  REQUIRE_EMAIL_VERIFICATION: t("REQUIRE_EMAIL_VERIFICATION")
    ? t("REQUIRE_EMAIL_VERIFICATION") === "true"
    : Boolean(t("MAIL_USER") && t("MAIL_PASS")),

  // ===== AI (Gemini) =====
  GEMINI_API_KEY: t("GEMINI_API_KEY"),
  GEMINI_MODEL: t("GEMINI_MODEL") || "gemini-2.5-flash",
  // Model du phong lan luot thu khi model chinh qua tai / het han muc
  GEMINI_FALLBACK_MODELS: (t("GEMINI_FALLBACK_MODELS") || "gemini-2.5-flash-lite,gemini-2.0-flash")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean),

  // ===== AI agent =====
  // gemini (mac dinh) | openai (bat ky API tuong thich OpenAI: OpenAI, OpenRouter, Ollama, LM Studio...)
  AI_PROVIDER: (t("AI_PROVIDER") || "gemini").toLowerCase(),
  OPENAI_BASE_URL: t("OPENAI_BASE_URL") || "https://api.openai.com/v1",
  OPENAI_API_KEY: t("OPENAI_API_KEY"),
  OPENAI_MODEL: t("OPENAI_MODEL") || "gpt-4o-mini",
  AI_MAX_STEPS: Number(t("AI_MAX_STEPS")) || 6,  // so vong goi tool toi da cho 1 cau hoi
  AI_DAILY_MESSAGE_LIMIT: Number(t("AI_DAILY_MESSAGE_LIMIT")) || 100,  // so tin nhan AI moi nguoi / ngay
  /** Bao cao email dinh ky: AI viet nhan xet (false -> nhan xet theo quy tac, khong ton token) */
  REPORT_EMAIL_AI: t("REPORT_EMAIL_AI") !== "false",
  AI_REQUEST_TIMEOUT_MS: Number(t("AI_REQUEST_TIMEOUT_MS")) || 60000,  // het thoi gian cho 1 lan goi LLM

  // Co Redis -> dung chung cache, hang doi job (BullMQ), gioi han tan suat giua cac instance
  REDIS_URL: t("REDIS_URL"),

  // Ty gia (goc USD). Mac dinh API cong khai khong can key; co the tro sang nguon khac cung dinh dang.
  FX_API_URL: t("FX_API_URL") || "https://open.er-api.com/v6/latest/USD",

  // ===== Van hanh =====
  // Email nhan canh bao khi job nen loi (cach nhau dau phay); admin van nhan thong bao trong app
  ALERT_EMAILS: t("ALERT_EMAILS")
    .split(",")
    .map((email) => email.trim())
    .filter(Boolean),
  DISABLE_JOBS: t("DISABLE_JOBS") === "true",
  /** "auto" (mac dinh): co REDIS_URL thi dung hang doi BullMQ, khong thi node-cron. "cron": luon node-cron */
  JOB_QUEUE: (t("JOB_QUEUE") || "auto").toLowerCase(),
  /** So request / phut / nguoi dung (ngoai gioi han theo IP) */
  USER_RATE_LIMIT_READ: Number(t("USER_RATE_LIMIT_READ")) || 600,
  USER_RATE_LIMIT_WRITE: Number(t("USER_RATE_LIMIT_WRITE")) || 120,
  /** Passkey: RP ID = ten mien frontend (khong co scheme/cong); origin duoc phep (mac dinh CLIENT_URLS) */
  WEBAUTHN_RP_ID: t("WEBAUTHN_RP_ID"),
  WEBAUTHN_RP_NAME: t("WEBAUTHN_RP_NAME") || "Money Manager",
  WEBAUTHN_ORIGINS: t("WEBAUTHN_ORIGINS"),
  /** Van tay SHA-256 chung chi ky app Android (cach nhau dau phay): passkey trong WebView cua app */
  ANDROID_CERT_SHA256: t("ANDROID_CERT_SHA256"),
  /** Web Push (PWA): tao bang `npx web-push generate-vapid-keys` */
  VAPID_PUBLIC_KEY: t("VAPID_PUBLIC_KEY"),
  VAPID_PRIVATE_KEY: t("VAPID_PRIVATE_KEY"),
  VAPID_SUBJECT: t("VAPID_SUBJECT") || "mailto:admin@money-manager.local",
  /** FCM (app Android/iOS): JSON service account Firebase (noi dung, base64 hoac duong dan file) */
  FCM_SERVICE_ACCOUNT: t("FCM_SERVICE_ACCOUNT"),
  /** Bot Telegram (@BotFather): nhap nhanh giao dich + kenh thong bao. Webhook: API_PUBLIC_URL/api/telegram/webhook */
  TELEGRAM_BOT_TOKEN: t("TELEGRAM_BOT_TOKEN"),
  TELEGRAM_BOT_USERNAME: t("TELEGRAM_BOT_USERNAME").replace(/^@/, ""),
  /** Header X-Telegram-Bot-Api-Secret-Token; de trong -> suy ra on dinh tu JWT_ACCESS_SECRET */
  TELEGRAM_WEBHOOK_SECRET: t("TELEGRAM_WEBHOOK_SECRET"),
  TELEGRAM_API_BASE: t("TELEGRAM_API_BASE") || "https://api.telegram.org",
  /** /api/docs (Swagger UI) + /api/docs/openapi.json: mac dinh bat ngoai production */
  API_DOCS: t("API_DOCS") ? t("API_DOCS") === "true" : (process.env.NODE_ENV || "development") !== "production",
  APP_VERSION: t("APP_VERSION") || t("RENDER_GIT_COMMIT").slice(0, 12) || "dev",  // tra ve trong /api/health (Render tu dat RENDER_GIT_COMMIT)

  // ===== Upload =====
  UPLOAD_DIR: t("UPLOAD_DIR") || "uploads",
  MAX_FILE_SIZE: Number(t("MAX_FILE_SIZE")) || 5 * 1024 * 1024,  // 5 MB moi file

  // ===== Dang nhap OAuth (de trong = an nut dang nhap tuong ung) =====
  GOOGLE_CLIENT_ID: t("GOOGLE_CLIENT_ID"),
  GOOGLE_CLIENT_SECRET: t("GOOGLE_CLIENT_SECRET"),
  FACEBOOK_CLIENT_ID: t("FACEBOOK_CLIENT_ID"),
  FACEBOOK_CLIENT_SECRET: t("FACEBOOK_CLIENT_SECRET"),
  GITHUB_CLIENT_ID: t("GITHUB_CLIENT_ID"),
  GITHUB_CLIENT_SECRET: t("GITHUB_CLIENT_SECRET"),
};

// Fail fast if secrets are missing — predictable defaults are a security risk
const REQUIRED = ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"];
const missing = REQUIRED.filter((k) => !env[k]);
if (missing.length > 0) {
  throw new Error(
    `[STARTUP] Missing required env vars: ${missing.join(", ")}. ` +
    "Set these in your .env file before starting the server."
  );
}

// Derive 2FA secret from access secret if not explicitly set.
// This is still safer than sharing the same secret because the derived value
// cannot be used to forge access tokens — the suffix changes the HMAC key.
if (!env.JWT_2FA_SECRET) {
  env.JWT_2FA_SECRET = env.JWT_ACCESS_SECRET + ":2fa";
}

// Secret webhook Telegram: chi gom [A-Za-z0-9_-]; khong dat -> HMAC tu JWT secret (on dinh giua cac lan khoi dong)
if (!/^[A-Za-z0-9_-]{16,256}$/.test(env.TELEGRAM_WEBHOOK_SECRET)) {
  env.TELEGRAM_WEBHOOK_SECRET = crypto.createHmac("sha256", env.JWT_ACCESS_SECRET).update("telegram-webhook").digest("hex");
}

export default env;
