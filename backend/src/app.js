import http from "http";
import express from "express";
import compression from "compression";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";

import env from "./config/env.js";
import { requestContextMiddleware } from "./utils/requestContext.js";
import { accessLog } from "./middlewares/accessLog.js";
import healthRoute from "./routes/healthRoute.js";
import reportUnsubscribeRoute from "./routes/reportUnsubscribeRoute.js";
import { errorHandler, notFoundHandler } from "./middlewares/errorMiddleware.js";
import rateLimit from "express-rate-limit";
import { MINUTE, isReadRequest, rateLimitOptions } from "./middlewares/rateLimiters.js";

// routes
import authRoute from "./routes/authRoute.js";
import walletRoute from "./routes/walletRoute.js";
import categoryRoute from "./routes/categoryRoute.js";
import transactionRoute from "./routes/transactionRoute.js";
import reportRoute from "./routes/reportRoute.js";
import aiRoute from "./routes/aiRoute.js";
import fileRoute from "./routes/fileRoute.js";
import feedbackRoute from "./routes/feedbackRoute.js";
import adminRoute from "./routes/adminRoute.js";
import currencyRoute from "./routes/currencyRoute.js";
import importRoute from "./routes/importRoute.js";
import pushRoute from "./routes/pushRoute.js";
import categoryRuleRoute from "./routes/categoryRuleRoute.js";
import { bankConnectionRouter, bankWebhookRouter } from "./routes/bankRoute.js";
import { bankAccountRouter, billSplitRouter } from "./routes/vietQrRoute.js";
import { telegramRouter, telegramWebhookRouter } from "./routes/telegramRoute.js";
import accountRoute from "./routes/accountRoute.js";
import netWorthRoute from "./routes/netWorthRoute.js";
import { buildOpenApiDocument } from "./docs/openapiGenerator.js";
import * as models from "./models/index.js";
import { registerReportCacheHooks } from "./services/reportCache.js";
import { mountSwaggerUi } from "./docs/swaggerUi.js";
import {
  budgetRouter,
  fixedRouter,
  goalRouter,
  debtRouter,
  templateRouter,
  notifRouter,
} from "./routes/moduleRoutes.js";

/**
 * Webhook tu may chu doi tac (SePay/Casso, Telegram): nhieu nguoi dung chung vai IP cua doi tac
 * -> khong ap gioi han theo IP o day (route co gioi han rieng theo token).
 */
const isPartnerWebhook = (req) => req.path.startsWith("/bank-webhooks/") || req.path.startsWith("/telegram/webhook");

// Gioi han theo IP cho toan API (bo sung cho gioi han theo nguoi dung o authMiddleware)
// goi rateLimit truc tiep de CodeQL thay moi route /api deu co gioi han tan suat
const globalLimiter = rateLimit(rateLimitOptions({ name: "ip", windowMs: MINUTE, limit: 300, skip: isPartnerWebhook, enabledInTest: true }));

// Chat hon cho thao tac ghi (POST/PUT/PATCH/DELETE)
const writeLimiter = rateLimit(
  rateLimitOptions({
    name: "ip-write",
    windowMs: MINUTE,
    limit: 120,
    message: "Quá nhiều yêu cầu ghi, vui lòng thử lại sau",
    skip: (req) => isReadRequest(req) || req.method === "OPTIONS" || isPartnerWebhook(req),
    enabledInTest: true,
  })
);

// cache bao cao tu bo khi du lieu doi (hook model) - dang ky 1 lan khi nap app
registerReportCacheHooks(models);

/** [duong dan sau /api, router, tag tai lieu] - dung chung cho mount va sinh OpenAPI */
export const API_ROUTES = [
  ["/auth", authRoute, "Auth"],
  ["/account", accountRoute, "Privacy"],
  ["/wallets", walletRoute, "Wallets"],
  ["/categories", categoryRoute, "Categories"],
  ["/category-rules", categoryRuleRoute, "Category rules"],
  ["/transactions", transactionRoute, "Transactions"],
  ["/budgets", budgetRouter, "Budgets"],
  ["/fixed-expenses", fixedRouter, "Fixed expenses"],
  ["/goals", goalRouter, "Goals"],
  ["/debts", debtRouter, "Debts"],
  ["/templates", templateRouter, "Templates"],
  ["/notifications", notifRouter, "Notifications"],
  ["/reports", reportRoute, "Reports"],
  ["/net-worth", netWorthRoute, "Net worth"],
  ["/ai", aiRoute, "AI"],
  ["/files", fileRoute, "Files"],
  ["/feedback", feedbackRoute, "Feedback"],
  ["/admin", adminRoute, "Admin"],
  ["/currencies", currencyRoute, "Currencies"],
  ["/imports", importRoute, "Imports"],
  ["/push", pushRoute, "Push"],
  ["/bank-connections", bankConnectionRouter, "Bank sync"],
  ["/bank-webhooks", bankWebhookRouter, "Bank sync"],
  ["/bank-accounts", bankAccountRouter, "VietQR"],
  ["/bill-splits", billSplitRouter, "Bill split"],
  // webhook truoc: /telegram dung protectedRoute cho moi duong con
  ["/telegram/webhook", telegramWebhookRouter, "Telegram"],
  ["/telegram", telegramRouter, "Telegram"],
  ["/health", healthRoute, "System"],
];

export const createApp = () => {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  // dat dau tien: moi log/loi sau do deu co requestId
  app.use(requestContextMiddleware);
  if (env.NODE_ENV !== "test") app.use(accessLog);
  app.use(compression());

  const allowedOrigins = env.ALLOWED_ORIGINS;

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "https:"],
          connectSrc: ["'self'", "https:"],
          fontSrc: ["'self'", "data:"],
          objectSrc: ["'none'"],
          upgradeInsecureRequests: env.NODE_ENV === "production" ? [] : null,
        },
      },
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    })
  );

  // link "Tat bao cao" trong email: cong khai, truoc cors() (form POST cung domain API)
  app.use("/api/reports/email/unsubscribe", express.urlencoded({ extended: false, limit: "4kb" }), reportUnsubscribeRoute);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`CORS blocked origin: ${origin}`));
      },
      credentials: true,
      // cho phep frontend doc requestId de hien "Mã lỗi" khi bao loi
      exposedHeaders: ["X-Request-Id"],
    })
  );

  // Reduced body limit — financial data doesn't need 10MB
  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ extended: true, limit: "2mb" }));
  app.use(cookieParser());

  // Rate limit (tat trong test de chay duoc kich ban request dong thoi)
  if (env.NODE_ENV !== "test") {
    app.use("/api", globalLimiter);
    app.use("/api", writeLimiter);
  }

  // File nguoi dung KHONG con phuc vu cong khai qua /uploads: xem /api/files (can dang nhap + dung chu)

  app.use("/api/health", healthRoute);
  for (const [path, router] of API_ROUTES) app.use(`/api${path}`, router);

  // Tai lieu API sinh tu route + zod (tat o production tru khi API_DOCS=true)
  if (env.API_DOCS) {
    const document = buildOpenApiDocument(API_ROUTES, { version: env.APP_VERSION });
    app.get("/api/docs/openapi.json", (req, res) => res.json(document));
    mountSwaggerUi(app, "/api/docs");
  }

  app.get("/api", (req, res) => {
    res.json({ success: true, message: "Money Manager API" });
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};

export const createHttpServer = (app) => http.createServer(app);
