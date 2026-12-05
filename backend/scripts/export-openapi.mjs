#!/usr/bin/env node
/**
 * Xuat tai lieu OpenAPI (sinh tu route + zod) ra docs/openapi.json.
 *   node scripts/export-openapi.mjs           -> ghi file
 *   node scripts/export-openapi.mjs --check   -> bao loi neu file dang commit da cu (dung trong CI)
 * Frontend sinh kieu TypeScript tu file nay: cd frontend && npm run gen:api
 */
import fs from "node:fs";

// chi can nap route, khong ket noi DB/Redis -> dien gia tri gia cho bien bat buoc
const defaults = {
  JWT_ACCESS_SECRET: "openapi-export-access-secret-0123456789abcdef",
  JWT_REFRESH_SECRET: "openapi-export-refresh-secret-0123456789abcdef",
  JWT_2FA_SECRET: "openapi-export-2fa-secret-0123456789abcdef",
  DB_NAME: "openapi_export",
  REDIS_URL: "",
  LOG_LEVEL: "error",
};
for (const [key, value] of Object.entries(defaults)) process.env[key] ??= value;

const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const { API_ROUTES } = await import("../src/app.js");
const { buildOpenApiDocument } = await import("../src/docs/openapiGenerator.js");

const target = new URL("../../docs/openapi.json", import.meta.url);
const json = `${JSON.stringify(buildOpenApiDocument(API_ROUTES, { version: pkg.version }), null, 2)}\n`;

if (process.argv.includes("--check")) {
  const current = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
  if (current !== json) {
    console.error("docs/openapi.json đã cũ so với route/zod schema. Chạy: cd backend && npm run openapi");
    process.exit(1);
  }
  console.log("docs/openapi.json khớp với code.");
} else {
  fs.writeFileSync(target, json);
  console.log(`Đã ghi docs/openapi.json (${Object.keys(JSON.parse(json).paths).length} đường dẫn).`);
}
process.exit(0);
