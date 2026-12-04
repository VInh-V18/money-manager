import http from "http";
import express from "express";
import compression from "compression";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";

import env from "./config/env.js";
import { requestContextMiddleware } from "./utils/requestContext.js";
import { accessLog } from "./middlewares/accessLog.js";
import healthRoute from "./routes/healthRoute.js";
import reportUnsubscribeRoute from "./routes/reportUnsubscribeRoute.js";
import { errorHandler, notFoundHandler } from "./middlewares/errorMiddleware.js";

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
import { openApiDocument } from "./docs/openapi.js";
import {
  budgetRouter,
  fixedRouter,
  goalRouter,
  debtRouter,
  templateRouter,
  notifRouter,
} from "./routes/moduleRoutes.js";

// Global rate limiters
const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Quá nhiều yêu cầu, vui lòng thử lại sau" },
});

// Tighter limit for write operations (POST/PUT/DELETE)
const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Quá nhiều yêu cầu ghi, vui lòng thử lại sau" },
  skip: (req) => req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS",
});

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
  app.get("/api/docs/openapi.json", (req, res) => {
    res.json(openApiDocument);
  });

  app.use("/api/auth", authRoute);
  app.use("/api/wallets", walletRoute);
  app.use("/api/categories", categoryRoute);
  app.use("/api/transactions", transactionRoute);
  app.use("/api/budgets", budgetRouter);
  app.use("/api/fixed-expenses", fixedRouter);
  app.use("/api/goals", goalRouter);
  app.use("/api/debts", debtRouter);
  app.use("/api/templates", templateRouter);
  app.use("/api/notifications", notifRouter);
  app.use("/api/reports", reportRoute);
  app.use("/api/ai", aiRoute);
  app.use("/api/files", fileRoute);
  app.use("/api/feedback", feedbackRoute);
  app.use("/api/admin", adminRoute);
  app.use("/api/currencies", currencyRoute);
  app.use("/api/imports", importRoute);

  app.get("/api", (req, res) => {
    res.json({ success: true, message: "Money Manager API" });
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};

export const createHttpServer = (app) => http.createServer(app);
