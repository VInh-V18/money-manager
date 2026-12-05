/** Gui email giao dich: ma OTP (gui ngay, bat buoc co SMTP) va email thong bao (qua hang doi BullMQ neu co Redis). */

import { getTransporter, mailFrom } from "../config/mail.js";
import { deliverEmail } from "../jobs/queue.js";
import { AppError } from "../utils/errors.js";
import { escapeHtml } from "../utils/text.js";


/** Email ma OTP xac thuc email / dat lai mat khau. Chua cau hinh SMTP -> loi 500 (khong the hoan tat dang ky). */
export const sendOtpEmail = async ({ to, code, purpose, displayName }) => {
  const transporter = getTransporter();

  const subject =
    purpose === "verify_email"
      ? "Xác nhận email - Money Manager"
      : "Khôi phục mật khẩu - Money Manager";

  const intro =
    purpose === "verify_email"
      ? "Cảm ơn bạn đã đăng ký! Vui lòng dùng mã OTP dưới đây để xác nhận email:"
      : "Chúng tôi nhận được yêu cầu đặt lại mật khẩu. Mã OTP của bạn:";

  const html = `
    <div style="font-family: -apple-system, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #1f2937;">
      <h2 style="color: #2563eb;">Xin chào ${escapeHtml(displayName || "bạn")}!</h2>
      <p>${intro}</p>
      <div style="background: #f3f4f6; border-radius: 8px; padding: 16px; text-align: center; margin: 24px 0;">
        <span style="font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #2563eb;">${code}</span>
      </div>
      <p style="color: #6b7280; font-size: 14px;">Mã có hiệu lực trong 10 phút. Không chia sẻ mã này với ai.</p>
    </div>
  `;

  if (!transporter) {
    throw new AppError(
      "Chưa cấu hình SMTP. Hãy thiết lập MAIL_USER và MAIL_PASS để gửi OTP qua email.",
      500
    );
  }

  return transporter.sendMail({
    from: mailFrom,
    to,
    subject,
    html,
  });
};

/** Ban email cua 1 thong bao trong app (khi nguoi dung bat thong bao email). Chua cau hinh SMTP -> bo qua. */
export const sendNotificationEmail = async ({ to, title, message, severity = "info" }) => {
  if (!getTransporter()) return null;

  const color =
    severity === "danger" ? "#dc2626" : severity === "warning" ? "#d97706" : "#2563eb";

  // co Redis: vao hang doi BullMQ (tu thu lai khi SMTP loi); khong co: gui ngay
  return deliverEmail({
    from: mailFrom,
    to,
    subject: `${String(title).replace(/[\r\n]+/g, " ")} - Money Manager`,
    html: `
      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#111827;">
        <h2 style="color:${color};margin:0 0 12px;">${escapeHtml(title)}</h2>
        <p style="font-size:15px;line-height:1.6;margin:0;">${escapeHtml(message)}</p>
        <p style="color:#6b7280;font-size:13px;margin-top:24px;">Bạn nhận email này vì đã bật thông báo email trong Money Manager.</p>
      </div>
    `,
  });
};
