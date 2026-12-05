/**
 * Sinh file lien ket ten mien <-> app (chay truoc `vite build`, Vercel goi qua "prebuild"):
 *   public/.well-known/assetlinks.json            Android: App Links + passkey trong WebView
 *   public/.well-known/apple-app-site-association iOS: Universal Links + webcredentials (passkey)
 *
 * Bien moi truong (dat tren Vercel):
 *   ANDROID_PACKAGE_NAME   mac dinh vn.moneymanager.app
 *   ANDROID_CERT_SHA256    van tay SHA-256 chung chi ky APK/AAB ("AB:CD:..."), nhieu cai cach nhau dau phay
 *                          (keytool -list -v -keystore ... hoac Play Console > App signing)
 *   IOS_TEAM_ID            Team ID Apple Developer (10 ky tu)
 *   IOS_BUNDLE_ID          mac dinh vn.moneymanager.app
 * Thieu bien -> khong sinh file tuong ung (va xoa file cu do script nay sinh ra).
 */
import { mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "public", ".well-known");
const env = process.env;

// Doc va kiem tra bien moi truong; sai dinh dang -> dung build (exit 1) thay vi sinh file sai
const pkg = (env.ANDROID_PACKAGE_NAME || "vn.moneymanager.app").trim();
const certs = (env.ANDROID_CERT_SHA256 || "")
  .split(",")
  .map((s) => s.trim().toUpperCase())
  .filter(Boolean);
const bad = certs.filter((c) => !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(c));
if (bad.length) {
  console.error(`[well-known] ANDROID_CERT_SHA256 sai định dạng (cần 32 cặp hex "AB:CD:..."): ${bad.join(", ")}`);
  process.exit(1);
}
const teamId = (env.IOS_TEAM_ID || "").trim();
if (teamId && !/^[A-Z0-9]{10}$/.test(teamId)) {
  console.error(`[well-known] IOS_TEAM_ID phải gồm 10 ký tự chữ hoa/số: ${teamId}`);
  process.exit(1);
}
const bundleId = (env.IOS_BUNDLE_ID || "vn.moneymanager.app").trim();

/** Ghi file JSON vao public/.well-known (tao thu muc neu chua co) */
const write = (name, data) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), `${JSON.stringify(data, null, 2)}\n`);
  console.log(`[well-known] Đã tạo public/.well-known/${name}`);
};
/** Xoa file da sinh o lan truoc (khi bien moi truong bi go) */
const remove = (name) => {
  const file = join(dir, name);
  if (existsSync(file)) rmSync(file);
};

// Android: cho phep app mo link cua ten mien nay va dung chung passkey / mat khau da luu
if (certs.length) {
  write("assetlinks.json", [
    {
      relation: ["delegate_permission/common.handle_all_urls", "delegate_permission/common.get_login_creds"],
      target: { namespace: "android_app", package_name: pkg, sha256_cert_fingerprints: certs },
    },
  ]);
} else remove("assetlinks.json");

// iOS: Universal Links (moi duong dan) + chia se passkey (webcredentials)
if (teamId) {
  const appId = `${teamId}.${bundleId}`;
  write("apple-app-site-association", {
    applinks: { details: [{ appIDs: [appId], components: [{ "/": "/*" }] }] },
    webcredentials: { apps: [appId] },
  });
} else remove("apple-app-site-association");
