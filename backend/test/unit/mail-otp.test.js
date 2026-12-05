/**
 * Kiem thu don vi (unit; bo test van can DB vi global-setup tao schema): email OTP khong chen duoc HTML
 * tu ten hien thi (ai cung dang ky duoc bang email cua nguoi khac voi ten tuy y).
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { setTransporterForTesting } from "../../src/config/mail.js";
import { sendOtpEmail } from "../../src/services/mailService.js";

const sendMail = vi.fn(async () => ({ messageId: "test" }));

afterEach(() => {
  setTransporterForTesting(null);
  sendMail.mockClear();
});

describe("sendOtpEmail", () => {
  it("tên hiển thị được escape: không chèn được thẻ / liên kết giả vào email", async () => {
    setTransporterForTesting({ sendMail });
    await sendOtpEmail({
      to: "nan-nhan@test.local",
      code: "123456",
      purpose: "verify_email",
      displayName: '<a href="https://evil.example">Bấm vào đây để nhận quà</a>',
    });
    const { html } = sendMail.mock.calls[0][0];
    expect(html).not.toContain("<a href=");
    expect(html).toContain("&lt;a href=&quot;https://evil.example&quot;&gt;");
    expect(html).toContain("123456");
  });

  it("không có tên -> chào 'bạn'", async () => {
    setTransporterForTesting({ sendMail });
    await sendOtpEmail({ to: "a@test.local", code: "654321", purpose: "reset_password" });
    expect(sendMail.mock.calls[0][0].html).toContain("Xin chào bạn!");
  });
});
