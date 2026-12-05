/**
 * Ket noi SMTP (nodemailer) de gui email: OTP, canh bao, bao cao dinh ky.
 * Tao lan dau khi can gui; chua cau hinh MAIL_USER/MAIL_PASS thi tra null (app van chay, chi khong gui mail).
 */

import nodemailer from "nodemailer";
import env from "./env.js";
import { logger } from "../utils/logger.js";

let transporter = null;  // ket noi SMTP that, tao 1 lan roi dung lai
let override = null;  // transport gia do test cai vao

/** Chi dung trong test: thay SMTP that bang transport gia (ghi lai thu da gui) */
export const setTransporterForTesting = (fake) => {
  override = fake;
};

/** Lay transporter de gui mail; null neu chua cau hinh SMTP (noi goi phai tu bo qua). */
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
    secure: env.MAIL_PORT === 465,  // 465: SSL ngay tu dau; 587: nang cap bang STARTTLS
    auth: { user: env.MAIL_USER, pass: env.MAIL_PASS },
    family: 4, // force IPv4, Render does not support IPv6 outbound
  });

  return transporter;
};

// Nguoi gui hien trong email: "Money Manager" <MAIL_USER>
export const mailFrom = `"${env.MAIL_FROM_NAME}" <${env.MAIL_USER || "noreply@money.local"}>`;
