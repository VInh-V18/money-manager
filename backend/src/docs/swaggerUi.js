/** Gan trang Swagger UI (tai lieu API tuong tac) vao /api/docs - chi bat khi API_DOCS=true hoac ngoai production. */

import express from "express";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/** Swagger UI tu goi swagger-ui-dist (khong CDN, hop CSP script-src 'self') */
export const mountSwaggerUi = (app, basePath) => {
  const assets = require("swagger-ui-dist").getAbsoluteFSPath();
  const page = `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Money Manager API</title><link rel="stylesheet" href="${basePath}/assets/swagger-ui.css"></head>
<body><div id="swagger-ui"></div>
<script src="${basePath}/assets/swagger-ui-bundle.js"></script>
<script src="${basePath}/init.js"></script></body></html>`;
  const init = `window.ui = SwaggerUIBundle({ url: "${basePath}/openapi.json", dom_id: "#swagger-ui", deepLinking: true, persistAuthorization: false, tryItOutEnabled: false });`;
  app.get(basePath, (req, res) => res.type("html").send(page));
  app.get(`${basePath}/init.js`, (req, res) => res.type("application/javascript").send(init));
  app.use(`${basePath}/assets`, express.static(assets, { index: false, maxAge: "7d" }));
};
