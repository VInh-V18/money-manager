/**
 * Kiem thu giao dien (Vitest + jsdom + Testing Library, API bi gia lap): ReportEmailSettings.
 * Chay: cd frontend && npx vitest run src/components/settings/ReportEmailSettings.test.tsx
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { ReportEmailSettings } from "./ReportEmailSettings";
import { reportService } from "@/services/reportService";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/services/reportService", () => ({ reportService: { emailPreview: vi.fn(), emailSendTest: vi.fn() } }));
const mocked = vi.mocked(reportService);

beforeEach(() => vi.clearAllMocks());

describe("ReportEmailSettings", () => {
  it("xem trước mở hộp thoại có iframe sandbox chứa email", async () => {
    mocked.emailPreview.mockResolvedValue({
      subject: "Báo cáo tháng 11/2026: thu 15.000.000đ, chi 4.350.000đ",
      html: "<p>Nội dung email</p>",
      narrativeSource: "ai",
      hasActivity: true,
      range: { from: "2026-11-01", to: "2026-11-30", label: "tháng 11/2026" },
    });
    render(<ReportEmailSettings value="monthly" onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: /Xem trước báo cáo tháng/ }));
    expect(mocked.emailPreview).toHaveBeenCalledWith("monthly");
    expect(await screen.findByText(/thu 15.000.000đ/)).toBeInTheDocument();
    const frame = screen.getByTitle("Xem trước email báo cáo");
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame).toHaveAttribute("srcdoc", "<p>Nội dung email</p>");
    expect(screen.getByText(/Nhận xét do AI viết/)).toBeInTheDocument();
  });

  it("gửi thử báo cáo tuần và báo lỗi khi máy chủ chưa cấu hình SMTP", async () => {
    mocked.emailSendTest.mockResolvedValueOnce({ message: "Đã gửi báo cáo thử tới a@b.c", sent: true });
    mocked.emailSendTest.mockRejectedValueOnce(new Error("Chưa cấu hình SMTP"));
    render(<ReportEmailSettings value="off" onChange={vi.fn()} />);
    const button = screen.getByRole("button", { name: /Gửi thử/ });
    await userEvent.click(button);
    expect(mocked.emailSendTest).toHaveBeenCalledWith("weekly");
    expect(toast.success).toHaveBeenCalledWith("Đã gửi báo cáo thử tới a@b.c");
    await userEvent.click(button);
    expect(toast.error).toHaveBeenCalled();
  });
});
