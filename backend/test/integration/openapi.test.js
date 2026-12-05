/**
 * Kiem thu tich hop (API + MySQL that): Tai lieu OpenAPI sinh tu route + zod.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/openapi.test.js
 */

import fs from "node:fs";
import { describe, it, expect, afterAll } from "vitest";
import { api } from "../helpers/factory.js";
import { API_ROUTES } from "../../src/app.js";
import { buildOpenApiDocument } from "../../src/docs/openapiGenerator.js";
import { sequelize } from "../../src/models/index.js";

afterAll(() => sequelize.close());

const operations = (doc) =>
  Object.entries(doc.paths).flatMap(([path, ops]) => Object.entries(ops).map(([method, op]) => ({ path, method, op })));

describe("Tài liệu OpenAPI sinh từ route + zod", () => {
  it("phục vụ openapi.json: đủ route, body lấy từ schema zod, bảo mật đúng", async () => {
    const res = await api().get("/api/docs/openapi.json");
    expect(res.status).toBe(200);
    const doc = res.body;
    expect(doc.openapi).toBe("3.1.0");
    const ops = operations(doc);
    expect(ops.length).toBeGreaterThan(150);
    expect(new Set(ops.map((o) => o.op.operationId)).size).toBe(ops.length);
    // moi route deu co mo ta that (khong roi ve "METHOD /path")
    expect(ops.filter((o) => o.op.summary === `${o.method.toUpperCase()} ${o.path}`).map((o) => o.op.summary)).toEqual([]);

    const reconcile = doc.paths["/wallets/{id}/reconcile"].post;
    const body = reconcile.requestBody.content["application/json"].schema;
    expect(body.properties.actualBalance.type).toBe("number");
    expect(body.properties.mode.enum).toEqual(["adjust", "transaction"]);
    expect(body.required).toContain("actualBalance");
    expect(reconcile.security).toEqual([{ bearerAuth: [] }]);
    expect(reconcile.parameters).toEqual([expect.objectContaining({ name: "id", in: "path", required: true })]);

    const list = doc.paths["/transactions"].get;
    expect(list.parameters.map((p) => p.name)).toEqual(expect.arrayContaining(["page", "limit"]));
    expect(list.parameters.every((p) => p.in === "query")).toBe(true);

    expect(doc.paths["/auth/signin"].post.security).toEqual([]);
    expect(doc.paths["/admin/system/jobs/{name}/run"].post.description).toContain("SUPER_ADMIN");
    expect(doc.paths["/ai/drafts/receipt"].post.requestBody.content).toHaveProperty("multipart/form-data");
    expect(doc.paths["/notifications/preferences"].put.requestBody.content["application/json"].schema.properties.reportEmailFrequency.enum).toEqual([
      "off",
      "weekly",
      "monthly",
      "both",
    ]);
  });

  it("docs/openapi.json đã commit khớp với code (frontend sinh kiểu từ file này)", () => {
    const pkg = JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
    const committed = JSON.parse(fs.readFileSync(new URL("../../../docs/openapi.json", import.meta.url), "utf8"));
    expect(committed).toEqual(JSON.parse(JSON.stringify(buildOpenApiDocument(API_ROUTES, { version: pkg.version }))));
  });

  it("Swagger UI chạy từ tài nguyên nội bộ (không CDN)", async () => {
    const page = await api().get("/api/docs");
    expect(page.status).toBe(200);
    expect(page.text).toContain('id="swagger-ui"');
    expect(page.text).not.toMatch(/https?:\/\//);
    const bundle = await api().get("/api/docs/assets/swagger-ui-bundle.js");
    expect(bundle.status).toBe(200);
    expect(bundle.headers["content-type"]).toMatch(/javascript/);
    const init = await api().get("/api/docs/init.js");
    expect(init.text).toContain("/api/docs/openapi.json");
  });
});
