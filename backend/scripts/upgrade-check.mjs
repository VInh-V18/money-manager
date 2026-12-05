#!/usr/bin/env node
/**
 * Kiem tra nang cap DB that su: ban dang chay production (--old) -> ban moi (--new) tren CUNG 1 DB.
 *
 *   1. Tao DB trong, khoi dong ban cu -> schema giong production, tao du lieu qua chinh API ban cu
 *      (nguoi dung, vi, danh muc, giao dich, chuyen tien, ngan sach, no, muc tieu, chi co dinh, mau, thung rac)
 *   2. Tat ban cu, khoi dong ban moi tren DB do -> sync + migration + index phai chay xong
 *   3. Doi chieu: dang nhap bang tai khoan cu, so du / so giao dich / tong thu chi khong doi,
 *      migration du, baseAmount duoc dien, API moi chay duoc tren du lieu cu
 *   4. Khoi dong lai ban moi lan nua (lan 2 khong duoc lam gi them)
 *
 * Chay (can MySQL/MariaDB, user co quyen tao DB):
 *   DB_USER=root DB_PASSWORD=root node scripts/upgrade-check.mjs --old ../../old/backend [--new .]
 * CI: job "upgrade" trong .github/workflows/ci.yml (old = nhanh main = production).
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import mysql from "mysql2/promise";

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(" ")
    .split("--")
    .filter(Boolean)
    .map((part) => part.trim().split(/\s+/))
    .map(([k, v]) => [k, v ?? true])
);
if (!args.old) {
  console.error("Thiếu --old <thư mục backend bản production>");
  process.exit(2);
}
const OLD_DIR = path.resolve(args.old);
const NEW_DIR = path.resolve(args.new || ".");
const DB = {
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.UPGRADE_DB_NAME || "money_manager_upgrade_check",
};
const PORT = Number(process.env.UPGRADE_PORT) || 5197;
const BASE = `http://127.0.0.1:${PORT}/api`;
const LOG_DIR = path.resolve(process.env.UPGRADE_LOG_DIR || "upgrade-logs");
fs.mkdirSync(LOG_DIR, { recursive: true });

// Cac kiem tra that bai (cuoi cung co phan tu nao thi thoat voi ma loi)
const failures = [];
/** In 1 dong ket qua kiem tra (dau tick / dau x) va ghi nhan neu that bai */
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(label);
};
/** In tieu de 1 buoc */
const step = (title) => console.log(`\n== ${title}`);

// Bien moi truong cho ca 2 ban backend: production, khong job nen, khong goi dich vu ngoai
const serverEnv = {
  ...process.env,
  NODE_ENV: "production",
  PORT: String(PORT),
  DB_HOST: DB.host,
  DB_PORT: String(DB.port),
  DB_USER: DB.user,
  DB_PASSWORD: DB.password,
  DB_NAME: DB.database,
  DB_SSL: "false",
  DB_SYNC_ALTER: "false",
  DB_SYNC_FORCE: "false",
  JWT_ACCESS_SECRET: "upgrade-check-access-secret-0123456789abcdef",
  JWT_REFRESH_SECRET: "upgrade-check-refresh-secret-0123456789abcdef",
  JWT_2FA_SECRET: "upgrade-check-2fa-secret-0123456789abcdef",
  CLIENT_URL: "https://app.example.com",
  CLIENT_URLS: "https://app.example.com",
  API_PUBLIC_URL: `http://127.0.0.1:${PORT}`,
  REDIS_URL: "",
  MAIL_USER: "",
  MAIL_PASS: "",
  GEMINI_API_KEY: "",
  SENTRY_DSN: "",
  LOG_TO_FILE: "false",
  TELEGRAM_BOT_TOKEN: "",
  // job nen goi mang ngoai (ty gia, Telegram) - khong lien quan nang cap schema
  DISABLE_JOBS: "true",
};

/** Khoi dong 1 ban backend, doi /api/health; tra ve ham dung */
const startServer = async (dir, label) => {
  const logFile = path.join(LOG_DIR, `${label}.log`);
  const out = fs.openSync(logFile, "w+");
  // doc lai log qua chinh file descriptor nay (khong mo lai theo duong dan -> khong co race)
  const readLog = () => {
    const buf = Buffer.alloc(fs.fstatSync(out).size);
    fs.readSync(out, buf, 0, buf.length, 0);
    return buf.toString("utf8");
  };
  const child = spawn(process.execPath, ["src/server.js"], { cwd: dir, env: serverEnv, stdio: ["ignore", out, out] });
  let exited = null;
  child.on("exit", (code) => {
    exited = code ?? "signal";
  });
  const until = Date.now() + 120_000;
  while (Date.now() < until) {
    if (exited !== null) break;
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) {
        console.log(`  ${label}: đã chạy (log: ${path.relative(process.cwd(), logFile)})`);
        return {
          logFile,
          stop: async () => {
            if (exited !== null) return;
            const done = new Promise((resolve) => {
              child.once("exit", resolve);
            });
            child.kill("SIGTERM");
            const force = setTimeout(() => child.kill("SIGKILL"), 10_000);
            await done;
            clearTimeout(force);
          },
        };
      }
    } catch {
      /* chua mo cong */
    }
    await sleep(500);
  }
  child.kill("SIGKILL");
  const tail = readLog().split("\n").slice(-40).join("\n");
  throw new Error(`${label} không khởi động được (exit=${exited}). 40 dòng log cuối:\n${tail}`);
};

/** Goi API cua ban dang chay; tra { status, data, type } (khong nem loi) */
const api = async (method, url, { token, body } = {}) => {
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  const data = type.includes("json") ? await res.json() : await res.arrayBuffer();
  return { status: res.status, data, type };
};
/** Goi API va bat buoc thanh cong (>= 400 thi nem loi), tra phan data */
const must = async (method, url, opts) => {
  const res = await api(method, url, opts);
  if (res.status >= 400) throw new Error(`${method} ${url} -> ${res.status}: ${JSON.stringify(res.data).slice(0, 300)}`);
  return res.data?.data ?? res.data;
};

/** Date -> "YYYY-MM-DD" theo gio may */
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Ngay cach hom nay n ngay */
const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return ymd(d);
};

/**
 * Chup so lieu cua nguoi dung bang SQL truc tiep (so giao dich, tong thu chi, so du tung vi, so ban ghi cac bang)
 * de so sanh truoc / sau khi nang cap
 */
const snapshot = async (conn, userId) => {
  const [[tx]] = await conn.query(
    "SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN type='income' THEN amount END),0) AS income, COALESCE(SUM(CASE WHEN type='expense' THEN amount END),0) AS expense FROM transactions WHERE userId=? AND deletedAt IS NULL",
    [userId]
  );
  const [[trash]] = await conn.query("SELECT COUNT(*) AS n FROM transactions WHERE userId=? AND deletedAt IS NOT NULL", [userId]);
  const [wallets] = await conn.query("SELECT id, name, balance FROM wallets WHERE userId=? ORDER BY id", [userId]);
  const counts = {};
  for (const table of ["categories", "budgets", "debts", "financial_goals", "fixed_expenses", "expense_templates", "wallet_transfers"]) {
    const [[row]] = await conn.query(`SELECT COUNT(*) AS n FROM \`${table}\` WHERE userId=?`, [userId]);
    counts[table] = Number(row.n);
  }
  return {
    transactions: Number(tx.n),
    income: Number(tx.income),
    expense: Number(tx.expense),
    trash: Number(trash.n),
    wallets: wallets.map((w) => `${w.name}=${Number(w.balance)}`).join(", "),
    ...counts,
  };
};

/**
 * Kich ban: tao DB rong -> chay ban cu, tao du lieu qua API -> tat -> chay ban moi tren cung DB ->
 * so sanh du lieu, goi thu cac API -> khoi dong lai lan 2 (khong duoc chay migration nao nua)
 */
const main = async () => {
  console.log(`Nâng cấp: ${OLD_DIR}  ->  ${NEW_DIR}`);
  console.log(`DB: ${DB.user}@${DB.host}:${DB.port}/${DB.database}`);

  const admin = await mysql.createConnection({ host: DB.host, port: DB.port, user: DB.user, password: DB.password });
  await admin.query(`DROP DATABASE IF EXISTS \`${DB.database}\``);
  await admin.query(`CREATE DATABASE \`${DB.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await admin.end();
  const conn = await mysql.createConnection(DB);

  // ---------------------------------------------------------------- 1. ban cu + du lieu
  step("1. Bản production: tạo schema và dữ liệu qua API của chính nó");
  const old = await startServer(OLD_DIR, "old");
  const password = "Upgrade#Check2026";
  const username = "upgrade_check_user";
  const email = "upgrade.check@example.com";
  await must("POST", "/auth/signup", { body: { username, email, password, displayName: "Người dùng nâng cấp" } });
  await conn.query("UPDATE users SET isVerified = 1 WHERE email = ?", [email]);
  const { accessToken: oldToken, user: oldUser } = await must("POST", "/auth/signin", { body: { identifier: email, password } });
  const token = oldToken;

  const cash = (await must("POST", "/wallets", { token, body: { name: "Tiền mặt", type: "cash", initialBalance: 5_000_000 } })).wallet;
  const bank = (await must("POST", "/wallets", { token, body: { name: "Vietcombank", type: "bank", initialBalance: 20_000_000 } })).wallet;
  let categories = await must("GET", "/categories", { token });
  categories = categories.categories || categories.items || categories;
  const expenseCat = categories.find((c) => c.type === "expense") ||
    (await must("POST", "/categories", { token, body: { name: "Ăn uống", type: "expense" } })).category;
  const incomeCat = categories.find((c) => c.type === "income") ||
    (await must("POST", "/categories", { token, body: { name: "Lương", type: "income" } })).category;

  const txs = [
    { walletId: bank.id, categoryId: incomeCat.id, type: "income", amount: 15_000_000, description: "Lương tháng", transactionDate: daysAgo(20) },
    { walletId: cash.id, categoryId: expenseCat.id, type: "expense", amount: 45_000, description: "Phở bò", transactionDate: daysAgo(3) },
    { walletId: cash.id, categoryId: expenseCat.id, type: "expense", amount: 120_000, description: "Cà phê với bạn", note: "chia đôi", transactionDate: daysAgo(1) },
    { walletId: bank.id, categoryId: expenseCat.id, type: "expense", amount: 2_350_000, description: "Siêu thị", transactionDate: daysAgo(35) },
    { walletId: bank.id, categoryId: expenseCat.id, type: "expense", amount: 999_999.5, description: "Số lẻ", transactionDate: daysAgo(10) },
  ];
  const created = [];
  for (const body of txs) created.push((await must("POST", "/transactions", { token, body })).transaction);
  await must("DELETE", `/transactions/${created[1].id}`, { token });
  await must("POST", "/wallets/transfer", { token, body: { fromWalletId: bank.id, toWalletId: cash.id, amount: 1_000_000, fee: 3_300, transferDate: daysAgo(2) } });
  await must("POST", "/budgets", { token, body: { name: "Ăn uống tháng", categoryId: expenseCat.id, amount: 3_000_000, period: "monthly", startDate: daysAgo(15) } });
  await must("POST", "/debts", { token, body: { type: "owed_by_me", personName: "Lan", amount: 500_000, borrowedDate: daysAgo(5), dueDate: daysAgo(-10) } });
  await must("POST", "/goals", { token, body: { name: "Mua xe", targetAmount: 30_000_000, currentAmount: 2_000_000, startDate: daysAgo(30) } });
  await must("POST", "/fixed-expenses", { token, body: { walletId: bank.id, categoryId: expenseCat.id, name: "Internet", amount: 220_000, frequency: "monthly", dayOfMonth: 15, startDate: daysAgo(60) } });
  await must("POST", "/templates", { token, body: { walletId: cash.id, categoryId: expenseCat.id, name: "Cà phê", defaultAmount: 30_000, type: "expense" } });

  const before = await snapshot(conn, oldUser.id);
  const [[meta]] = await conn.query("SELECT COUNT(*) AS n FROM SequelizeMeta");
  console.log(`  dữ liệu: ${JSON.stringify(before)}`);
  console.log(`  migration đã ghi ở bản cũ: ${meta.n}`);
  await old.stop();

  // ---------------------------------------------------------------- 2. ban moi
  step("2. Bản mới khởi động trên DB đó (sync + migration + index)");
  const fresh = await startServer(NEW_DIR, "new");
  const newLog = fs.readFileSync(fresh.logFile, "utf8");
  check(!/\[(error|31merror)/i.test(newLog) && !/"level":"error"/.test(newLog), "log khởi động không có lỗi");

  // ---------------------------------------------------------------- 3. doi chieu
  step("3. Đối chiếu dữ liệu và API sau nâng cấp");
  const after = await snapshot(conn, oldUser.id);
  for (const key of Object.keys(before)) {
    check(String(before[key]) === String(after[key]), `${key} giữ nguyên`, String(after[key]));
  }
  const migrationFiles = fs.readdirSync(path.join(NEW_DIR, "src/migrations")).filter((f) => f.endsWith(".js"));
  const [metaRows] = await conn.query("SELECT name FROM SequelizeMeta");
  const applied = new Set(metaRows.map((r) => r.name));
  check(migrationFiles.every((f) => applied.has(f)), `đủ ${migrationFiles.length} migration`, `${applied.size} bản ghi`);
  const [[missingBase]] = await conn.query("SELECT COUNT(*) AS n FROM transactions WHERE baseAmount IS NULL");
  check(Number(missingBase.n) === 0, "baseAmount đã điền cho giao dịch cũ", `${missingBase.n} dòng thiếu`);

  const signin = await api("POST", "/auth/signin", { body: { identifier: email, password } });
  check(signin.status === 200 && Boolean(signin.data?.data?.accessToken), "đăng nhập bằng tài khoản cũ", `HTTP ${signin.status}`);
  const newToken = signin.data?.data?.accessToken;
  const ready = await api("GET", "/health/ready");
  check(ready.status === 200, "/api/health/ready", `HTTP ${ready.status} ${JSON.stringify(ready.data?.data?.checks || {}).slice(0, 200)}`);

  const smoke = [
    ["GET", "/auth/me"],
    ["GET", "/wallets"],
    ["GET", "/transactions?limit=5"],
    ["GET", "/transactions?paginate=cursor&limit=2"],
    ["GET", "/transactions/trash"],
    ["GET", `/reports/range?fromDate=${daysAgo(60)}&toDate=${daysAgo(0)}`],
    ["GET", "/reports/overview"],
    ["GET", "/reports/cashflow-forecast"],
    ["GET", "/budgets"],
    ["GET", "/budgets/suggestions"],
    ["GET", "/debts"],
    ["GET", "/goals"],
    ["GET", "/fixed-expenses"],
    ["GET", "/fixed-expenses/suggestions"],
    ["GET", "/templates"],
    ["GET", "/notifications"],
    ["GET", "/net-worth"],
    ["GET", "/category-rules"],
    ["GET", "/bank-connections"],
    ["GET", "/bank-accounts"],
    ["GET", "/telegram"],
    ["GET", "/account/deletion"],
    ["GET", "/auth/sessions"],
    ["GET", "/currencies"],
    ["GET", "/ai/status"],
    ["GET", `/reports/export/excel?fromDate=${daysAgo(60)}&toDate=${daysAgo(0)}`],
    ["GET", `/reports/export/pdf?fromDate=${daysAgo(60)}&toDate=${daysAgo(0)}`],
    ["GET", "/reports/export/backup-json"],
  ];
  for (const [method, url] of smoke) {
    const res = await api(method, url, { token: newToken });
    check(res.status === 200, `${method} ${url}`, `HTTP ${res.status}${res.status >= 400 ? ` ${JSON.stringify(res.data).slice(0, 160)}` : ""}`);
  }
  const newTx = await api("POST", "/transactions", {
    token: newToken,
    body: { walletId: cash.id, categoryId: expenseCat.id, type: "expense", amount: 55_000, description: "Bún chả sau nâng cấp", transactionDate: daysAgo(0) },
  });
  check(newTx.status === 201, "tạo giao dịch mới trên ví cũ", `HTTP ${newTx.status}`);
  const restored = await api("POST", `/transactions/${created[1].id}/restore`, { token: newToken });
  check(restored.status === 200, "khôi phục giao dịch xoá từ bản cũ", `HTTP ${restored.status}`);
  const [[cashRow]] = await conn.query("SELECT balance FROM wallets WHERE id = ?", [cash.id]);
  const expectedCash = 5_000_000 - 120_000 + 1_000_000 - 55_000 - 45_000;
  check(Math.abs(Number(cashRow.balance) - expectedCash) < 0.001, "số dư ví tiền mặt đúng sau thao tác mới", `${Number(cashRow.balance)} / ${expectedCash}`);
  await fresh.stop();

  // ---------------------------------------------------------------- 4. khoi dong lai
  step("4. Khởi động lại bản mới (lần 2 không được thay đổi gì)");
  const [[metaBefore]] = await conn.query("SELECT COUNT(*) AS n FROM SequelizeMeta");
  const again = await startServer(NEW_DIR, "new-restart");
  const [[metaAfter]] = await conn.query("SELECT COUNT(*) AS n FROM SequelizeMeta");
  check(Number(metaBefore.n) === Number(metaAfter.n), "không có migration chạy lại");
  const restartLog = fs.readFileSync(again.logFile, "utf8");
  check(!/Chạy \d+ migration/.test(restartLog), "không còn migration chờ");
  await again.stop();
  await conn.end();

  console.log(failures.length ? `\n✗ ${failures.length} kiểm tra thất bại: ${failures.join("; ")}` : "\n✓ Nâng cấp an toàn: dữ liệu giữ nguyên, bản mới chạy được trên DB của bản cũ");
  process.exit(failures.length ? 1 : 0);
};

main().catch((err) => {
  console.error(`\n✗ ${err.message}`);
  process.exit(1);
});
