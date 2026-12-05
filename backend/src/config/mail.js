import nodemailer from "nodemailer";
import env from "./env.js";
import { logger } from "../utils/logger.js";

let transporter = null;
let override = null;

/** Chi dung trong test: thay SMTP that bang transport gia (ghi lai thu da gui) */
export const setTransporterForTesting = (fake) => {
  override = fake;
};

export const getTransporter = () => {
  if (override) return override;
  if (transporter) return transporter;

  if (!env.MAIL_USER || !env.MAIL_PASS) {
    logger.warn("Chưa cấu hình MAIL_USER/MAIL_PASS, không thể gửi email");
    return null;
  }

  transporter = nodemailer.createTransport({
    host: env.MAIL_HOST,
    port: env.MAIL_PORT,
    secure: env.MAIL_PORT === 465,
    auth: { user: env.MAIL_USER, pass: env.MAIL_PASS },
    family: 4, // force IPv4, Render does not support IPv6 outbound
  });

  return transporter;
};

export const mailFrom = `"${env.MAIL_FROM_NAME}" <${env.MAIL_USER || "noreply@money.local"}>`;
