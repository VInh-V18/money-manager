// @ts-check
/**
 * Sinh tai lieu OpenAPI 3.1 tu chinh cac router Express + zod schema trong validate():
 * moi route that deu co mat, body/query/params lay tu schema dang dung de kiem tra
 * -> tai lieu va client TypeScript sinh ra (frontend `npm run gen:api`) khong lech voi code.
 */
import { z } from "zod";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { ROUTE_SUMMARIES } from "./routeSummaries.js";

const METHODS = /** @type {const} */ (["get", "post", "put", "patch", "delete"]);

/** @typedef {Record<string, any>} JsonSchema */
/** @typedef {{ openapi?: { schema?: import("zod").ZodType, source?: string, roles?: string[] } }} DocMeta */
/** Middleware co the mang metadata tai lieu (validate(), requireRoles()) */
/** @typedef {((...args: any[]) => any) & DocMeta} DocHandler */
/** @type {Record<string, string>} */
const SUMMARIES = ROUTE_SUMMARIES;

/**
 * zod -> JSON Schema (phia dau vao: gia tri client gui), bo cac khoa khong can trong OpenAPI
 * @param {import("zod").ZodType} schema
 * @returns {JsonSchema}
 */
const toSchema = (schema) => {
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
  /** @param {unknown} node @returns {any} */
  const strip = (node) => {
    if (Array.isArray(node)) return node.map(strip);
    if (!node || typeof node !== "object") return node;
    /** @type {JsonSchema} */
    const out = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === "$schema") continue;
      out[key] = strip(value);
    }
    return out;
  };
  return strip(json);
};

/** Express "/:id" -> OpenAPI "/{id}" @param {string} path */
const toOpenApiPath = (path) => path.replace(/:([A-Za-z0-9_]+)/g, "{$1}").replace(/\/+$/, "") || "/";

/** @param {string} method @param {string} path */
const operationIdOf = (method, path) =>
  method +
  path
    .split(/[/{}\-_.]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");

/** @param {import("zod").ZodType} schema @param {"query" | "path"} location */
const parametersFrom = (schema, location) => {
  const json = toSchema(schema);
  const required = new Set(json.required || []);
  /** @type {[string, JsonSchema][]} */
  const props = Object.entries(json.properties || {});
  return props.map(([name, prop]) => ({
    name,
    in: location,
    required: location === "path" ? true : required.has(name),
    schema: prop,
    ...(prop.description ? { description: prop.description } : {}),
  }));
};

const ENVELOPE = {
  type: "object",
  properties: { success: { type: "boolean" }, message: { type: "string" }, data: {} },
  required: ["success"],
};
const ERROR = {
  type: "object",
  properties: {
    success: { type: "boolean", const: false },
    message: { type: "string" },
    requestId: { type: "string" },
    errors: { type: "array", items: { type: "object", properties: { field: { type: "string" }, message: { type: "string" } } } },
  },
  required: ["success", "message"],
};
/** @param {string} description */
const errorResponse = (description) => ({ description, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } });

/**
 * @param {Array<[string, import("express").Router, string]>} mounts [duong dan goc, router, tag]
 * @param {{ version?: string }} [options]
 */
export const buildOpenApiDocument = (mounts, { version = "1.0.0" } = {}) => {
  /** @type {Record<string, Record<string, JsonSchema>>} */
  const paths = {};
  const tags = [];
  for (const [base, router, tag] of mounts) {
    tags.push({ name: tag });
    let authed = false;
    /** @type {string[] | null} */
    let routerRoles = null;
    // Express 5 khong khai bao kieu cho stack cua Router -> doc theo cau truc runtime
    /** @type {Array<{ handle: DocHandler, route?: { path: string, methods: Record<string, boolean>, stack: Array<{ handle: DocHandler }> } }>} */
    const stack = /** @type {any} */ (router).stack;
    for (const layer of stack) {
      if (!layer.route) {
        if (layer.handle === protectedRoute) authed = true;
        if (layer.handle?.openapi?.roles) routerRoles = layer.handle.openapi.roles;
        continue;
      }
      const handlers = layer.route.stack.map((l) => l.handle);
      const routeAuthed = authed || handlers.includes(protectedRoute);
      const roles = handlers.find((h) => h?.openapi?.roles)?.openapi?.roles || routerRoles;
      /** @type {Array<{ schema: import("zod").ZodType, source?: string }>} */
      const validators = /** @type {any[]} */ (handlers.filter((h) => h?.openapi?.schema).map((h) => h.openapi));
      const isUpload = handlers.some((h) => h?.name === "multerMiddleware");
      const fullPath = toOpenApiPath(`${base}${layer.route.path === "/" ? "" : layer.route.path}`);
      const pathParams = [...fullPath.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);

      for (const method of METHODS) {
        if (!layer.route.methods[method]) continue;
        /** @type {JsonSchema[]} */
        const parameters = [];
        /** @type {JsonSchema | undefined} */
        let requestBody;
        for (const { schema, source } of validators) {
          if (source === "query") parameters.push(...parametersFrom(schema, "query"));
          else if (source === "params") parameters.push(...parametersFrom(schema, "path"));
          else requestBody = { required: true, content: { "application/json": { schema: toSchema(schema) } } };
        }
        for (const name of pathParams) {
          if (!parameters.some((p) => p.in === "path" && p.name === name)) {
            parameters.push({ name, in: "path", required: true, schema: { type: "string" } });
          }
        }
        if (isUpload && !requestBody) {
          requestBody = {
            required: true,
            content: { "multipart/form-data": { schema: { type: "object", additionalProperties: { type: "string", format: "binary" } } } },
          };
        }
        const key = `${method.toUpperCase()} ${fullPath}`;
        /** @type {Record<number, JsonSchema>} */
        const responses = { 200: { description: "Thành công", content: { "application/json": { schema: { $ref: "#/components/schemas/Envelope" } } } } };
        if (validators.length || requestBody) responses[400] = errorResponse("Dữ liệu không hợp lệ");
        if (routeAuthed) responses[401] = errorResponse("Chưa đăng nhập hoặc phiên hết hạn");
        if (roles) responses[403] = errorResponse("Không đủ quyền");
        if (pathParams.length) responses[404] = errorResponse("Không tìm thấy");
        responses[500] = errorResponse("Lỗi máy chủ (kèm requestId)");

        paths[fullPath] ||= {};
        paths[fullPath][method] = {
          tags: [tag],
          operationId: operationIdOf(method, fullPath),
          summary: SUMMARIES[key] || key,
          ...(roles ? { description: `Chỉ dành cho vai trò: ${roles.join(", ")}` } : {}),
          ...(routeAuthed ? { security: [{ bearerAuth: [] }] } : { security: [] }),
          ...(parameters.length ? { parameters } : {}),
          ...(requestBody ? { requestBody } : {}),
          responses,
        };
      }
    }
  }

  const sortedPaths = Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b)));
  return {
    openapi: "3.1.0",
    info: {
      title: "Money Manager API",
      version,
      description:
        "Sinh tự động từ route Express và zod schema. Mọi phản hồi có dạng `{ success, message, data }`; lỗi kèm `requestId` để tra log.",
    },
    servers: [{ url: "/api" }],
    tags,
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
      schemas: { Envelope: ENVELOPE, Error: ERROR },
    },
    paths: sortedPaths,
  };
};
