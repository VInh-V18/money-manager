import { createLogger, format, transports } from "winston";
import path from "path";
import { fileURLToPath } from "url";
import { getRequestContext } from "./requestContext.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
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

const prettyLine = printf(({ level, message, timestamp: ts, stack, ...meta }) => {
  const { requestId, ...rest } = meta;
  const rid = requestId ? ` [${String(requestId).slice(0, 8)}]` : "";
  const metaStr = Object.keys(rest).length ? " " + JSON.stringify(rest) : "";
  return `${ts} [${level}]${rid}: ${stack || message}${metaStr}`;
});

const consoleFormat =
  LOG_FORMAT === "json"
    ? combine(timestamp(), json())
    : combine(colorize(), timestamp({ format: "HH:mm:ss" }), prettyLine);

const fileFormat = combine(timestamp(), json());

export const logger = createLogger({
  level: process.env.LOG_LEVEL || (isProduction ? "http" : "debug"),
  // ap dung truoc moi transport: moi dich den (console, file, Sentry...) deu co requestId/userId/job
  format: combine(withContext(), errors({ stack: true })),
  transports: [
    new transports.Console({ format: consoleFormat }),
    ...(LOG_TO_FILE
      ? [
          new transports.File({
            filename: path.join(logsDir, "error.log"),
            level: "error",
            format: fileFormat,
            maxsize: 5 * 1024 * 1024,
            maxFiles: 5,
          }),
          new transports.File({
            filename: path.join(logsDir, "combined.log"),
            format: fileFormat,
            maxsize: 10 * 1024 * 1024,
            maxFiles: 10,
          }),
        ]
      : []),
  ],
});

// Giu tuong thich voi code cu dung morgan stream
export const morganStream = {
  write: (message) => logger.http(message.trim()),
};
