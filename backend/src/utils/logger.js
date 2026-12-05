/**
 * Logger chung (winston). Moi dong log tu kem requestId / userId / ten job cua ngu canh hien tai.
 * Production: 1 dong JSON / ban ghi (de loc tren Render); dev: dang de doc co mau, ghi them file trong logs/.
 */

import { createLogger, format, transports } from "winston";
import path from "path";
import { fileURLToPath } from "url";
import { getRequestContext } from "./requestContext.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Thu muc log khi ghi file: backend/logs
const logsDir = path.join(__dirname, "../../logs");

const { combine, timestamp, printf, colorize, errors, json } = format;

const isProduction = process.env.NODE_ENV === "production";
/** json: 1 dong JSON/log (Render, Loki, Datadog... loc theo requestId/userId); pretty: de doc khi dev */
const LOG_FORMAT = (process.env.LOG_FORMAT || (isProduction ? "json" : "pretty")).toLowerCase();
/** Render/Docker: dia tam thoi -> mac dinh khong ghi file o production */
const LOG_TO_FILE = (process.env.LOG_TO_FILE || (isProduction ? "false" : "true")) === "true";

/** Gan requestId/userId/jobName cua context hien tai vao moi ban ghi log */
const withContext = format((info) => {
  const ctx = getRequestContext();
  if (ctx) {
    if (ctx.requestId && info.requestId === undefined) info.requestId = ctx.requestId;
    if (ctx.userId && info.userId === undefined) info.userId = ctx.userId;
    if (ctx.jobName && info.job === undefined) info.job = ctx.jobName;
  }
  return info;
});

// Dinh dang de doc khi dev: "12:00:01 [info] [abcd1234]: noi dung {meta}"
const prettyLine = printf(({ level, message, timestamp: ts, stack, ...meta }) => {
  const { requestId, ...rest } = meta;
  const rid = requestId ? ` [${String(requestId).slice(0, 8)}]` : "";
  const metaStr = Object.keys(rest).length ? " " + JSON.stringify(rest) : "";
  return `${ts} [${level}]${rid}: ${stack || message}${metaStr}`;
});

// Log ra console (Render doc tu stdout)
const consoleFormat =
  LOG_FORMAT === "json"
    ? combine(timestamp(), json())
    : combine(colorize(), timestamp({ format: "HH:mm:ss" }), prettyLine);

// Log ra file luon dang JSON
const fileFormat = combine(timestamp(), json());

export const logger = createLogger({
  // Muc toi thieu duoc ghi: production bo debug; dev ghi het
  level: process.env.LOG_LEVEL || (isProduction ? "http" : "debug"),
  // ap dung truoc moi transport: moi dich den (console, file, Sentry...) deu co requestId/userId/job
  format: combine(withContext(), errors({ stack: true })),
  transports: [
    new transports.Console({ format: consoleFormat }),
    ...(LOG_TO_FILE
      ? [
          new transports.File({
            // Chi loi; xoay vong toi da 5 file x 5 MB
            filename: path.join(logsDir, "error.log"),
            level: "error",
            format: fileFormat,
            maxsize: 5 * 1024 * 1024,
            maxFiles: 5,
          }),
          new transports.File({
            // Moi muc; xoay vong toi da 10 file x 10 MB
            filename: path.join(logsDir, "combined.log"),
            format: fileFormat,
            maxsize: 10 * 1024 * 1024,
            maxFiles: 10,
          }),
        ]
      : []),
  ],
});
