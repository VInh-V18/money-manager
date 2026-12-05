#!/usr/bin/env node
/**
 * Kiem tra nhanh production sau deploy (khong tao du lieu, khong can dang nhap):
 *   API_URL=https://<backend> APP_URL=https://<frontend> [EXPECT_VERSION=<git sha>] node scripts/smoke-prod.mjs
 *
 * - Doi backend thuc day (Render free ngu sau 15 phut) va chay dung ban EXPECT_VERSION (12 ky tu dau cua commit)
 * - /api/health/ready: DB, migration, job
 * - Hanh vi API: 401 dung dinh dang, rate limit header, CORS cho dung frontend, header bao mat, Swagger tat
 * - Frontend: trang chinh + route SPA + service worker + file JS, CSP / HSTS, bundle tro dung API_URL
 * - Tuy chon SMOKE_EMAIL + SMOKE_PASSWORD (tai khoan rieng de kiem tra): dang nhap va doc vai trang du lieu
 * Thoat 1 neu co kiem tra that bai.
 */
const API_URL = (process.env.API_URL || "").replace(/\/+$/, "");
const APP_URL = (process.env.APP_URL || "").replace(/\/+$/, "");
const EXPECT_VERSION = (process.env.EXPECT_VERSION || "").slice(0, 12);
// Cho backend toi da 15 phut (Render ngu + build lau)
const WAIT_SECONDS = Number(process.env.WAIT_SECONDS) || 900;
if (!API_URL || !APP_URL) {
  console.error("Cần API_URL và APP_URL");
  process.exit(2);
}

const failures = [];
const warnings = [];
/** In 1 dong ket qua (✓ / ✗); that bai thi ghi lai de cuoi cung thoat ma 1 */
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(label);
};
const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** fetch kem thoi han; khong tu theo chuyen huong (de kiem tra chinh xac ma HTTP); body JSON hoac chuoi */
const request = async (url, init = {}, timeoutMs = 60_000) => {
  const res = await fetch(url, { redirect: "manual", ...init, signal: AbortSignal.timeout(timeoutMs) });
  const type = res.headers.get("content-type") || "";
  const body = type.includes("json") ? await res.json().catch(() => null) : await res.text();
  return { status: res.status, headers: res.headers, body };
};

/** Goi /api/health moi 15 giay toi khi backend tra 200 va dung phien ban mong doi (hoac het WAIT_SECONDS) */
const waitForBackend = async () => {
  const until = Date.now() + WAIT_SECONDS * 1000;
  let last = "";
  while (Date.now() < until) {
    try {
      const res = await request(`${API_URL}/api/health`, {}, 90_000);
      const version = res.body?.data?.version || res.body?.version || "";
      last = `HTTP ${res.status}, version ${version || "?"}`;
      if (res.status === 200 && (!EXPECT_VERSION || version === EXPECT_VERSION)) return { ok: true, detail: last };
    } catch (err) {
      last = err.message;
    }
    await sleep(15_000);
  }
  return { ok: false, detail: last };
};

/** Chay lan luot: backend -> frontend -> (tuy chon) dang nhap tai khoan kiem tra */
const main = async () => {
  console.log(`API: ${API_URL}\nApp: ${APP_URL}${EXPECT_VERSION ? `\nChờ phiên bản: ${EXPECT_VERSION}` : ""}`);

  console.log("\n== Backend");
  const live = await waitForBackend();
  check(live.ok, EXPECT_VERSION ? `backend chạy bản ${EXPECT_VERSION}` : "backend phản hồi /api/health", live.detail);
  if (!live.ok) return;

  const ready = await request(`${API_URL}/api/health/ready`);
  const checks = ready.body?.data?.checks || {};
  check(ready.status === 200, "/api/health/ready", `HTTP ${ready.status} ${JSON.stringify(checks)}`);
  check(checks.database === "ok", "kết nối DB");
  check(checks.migrations === "ok", "đủ migration");

  // Dang nhap sai: phai la 401 dung dinh dang JSON va co header gioi han tan suat
  const signin = await request(`${API_URL}/api/auth/signin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: "smoke-check@invalid.example", password: "Sai#mat-khau-1" }),
  });
  check(signin.status === 401 && signin.body?.success === false, "đăng nhập sai -> 401 JSON chuẩn", `HTTP ${signin.status}`);
  check(Boolean(signin.headers.get("ratelimit-limit")), "có header RateLimit (giới hạn tần suất đang bật)");

  const me = await request(`${API_URL}/api/auth/me`);
  check(me.status === 401, "route cần đăng nhập -> 401 khi thiếu token", `HTTP ${me.status}`);

  // Preflight CORS tu ten mien frontend: phai cho phep va cho gui cookie
  const preflight = await request(`${API_URL}/api/auth/signin`, {
    method: "OPTIONS",
    headers: { Origin: APP_URL, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
  });
  check(preflight.headers.get("access-control-allow-origin") === APP_URL, "CORS cho phép frontend production", preflight.headers.get("access-control-allow-origin") || "không có");
  check(preflight.headers.get("access-control-allow-credentials") === "true", "CORS gửi kèm cookie (refresh token)");

  check(me.headers.get("x-content-type-options") === "nosniff", "header bảo mật API (helmet)");
  const docs = await request(`${API_URL}/api/docs`);
  check(docs.status === 404, "Swagger tắt ở production", `HTTP ${docs.status}`);

  console.log("\n== Frontend");
  const home = await request(`${APP_URL}/`);
  // Trang chu bi chuyen huong? (URL deploy rieng cua Vercel co the bat dang nhap Vercel)
  const location = (() => {
    try {
      return new URL(home.headers.get("location") || "", APP_URL);
    } catch {
      return null;
    }
  })();
  const vercelLogin = location?.hostname === "vercel.com" && /^\/(sso-api|login)\b/.test(location.pathname);
  if ([301, 302, 307, 308, 401].includes(home.status) && vercelLogin) {
    // URL rieng cua tung deploy bi Vercel Deployment Protection chan: khong kiem tra duoc, khong tinh la loi
    warnings.push(`bỏ qua frontend: ${APP_URL} cần đăng nhập Vercel - đặt biến PROD_APP_URL = tên miền production công khai`);
    console.log(`  ⚠ ${warnings.at(-1)}`);
    return;
  }
  check(home.status === 200 && typeof home.body === "string" && home.body.includes('id="root"'), "trang chính", `HTTP ${home.status}`);
  const csp = home.headers.get("content-security-policy") || "";
  check(csp.includes("default-src 'self'") && csp.includes("frame-ancestors 'none'"), "CSP");
  check(Boolean(home.headers.get("strict-transport-security")), "HSTS");
  const route = await request(`${APP_URL}/transactions`);
  check(route.status === 200, "route SPA (/transactions) trả index.html", `HTTP ${route.status}`);
  const sw = await request(`${APP_URL}/sw.js`);
  check(sw.status === 200, "service worker /sw.js", `HTTP ${sw.status}`);

  // Tai cac file JS trong index.html; ban build phai chua ten mien backend (VITE_API_URL dung luc build)
  const scripts = [...String(home.body).matchAll(/<script[^>]+src="([^"]+\.js)"/g)].map((m) => new URL(m[1], `${APP_URL}/`).href);
  check(scripts.length > 0, "index.html có file JS", `${scripts.length} file`);
  let bundle = "";
  for (const src of scripts) {
    const js = await request(src);
    check(js.status === 200, `tải ${new URL(src).pathname}`, `HTTP ${js.status}`);
    if (typeof js.body === "string") bundle += js.body;
  }
  const apiHost = new URL(API_URL).host;
  check(bundle.includes(apiHost), "bản build trỏ tới đúng backend", apiHost);

  if (process.env.SMOKE_EMAIL && process.env.SMOKE_PASSWORD) {
    console.log("\n== Tài khoản kiểm tra");
    const login = await request(`${API_URL}/api/auth/signin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: process.env.SMOKE_EMAIL, password: process.env.SMOKE_PASSWORD }),
    });
    const token = login.body?.data?.accessToken;
    check(login.status === 200 && Boolean(token), "đăng nhập", `HTTP ${login.status}`);
    if (token) {
      for (const path of ["/api/auth/me", "/api/wallets", "/api/transactions?limit=5", "/api/reports/overview", "/api/budgets", "/api/net-worth"]) {
        const res = await request(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${token}` } });
        check(res.status === 200, `GET ${path}`, `HTTP ${res.status}`);
      }
    }
  }
};

main()
  .catch((err) => {
    check(false, "lỗi không mong đợi", err.message);
  })
  .finally(() => {
    if (warnings.length) console.log(`\n⚠ ${warnings.length} cảnh báo: ${warnings.join("; ")}`);
    console.log(failures.length ? `\n✗ ${failures.length} kiểm tra thất bại` : "\n✓ Production hoạt động bình thường (phần kiểm tra được)");
    process.exit(failures.length ? 1 : 0);
  });
