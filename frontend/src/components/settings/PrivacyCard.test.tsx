/**
 * Kiem thu giao dien (Vitest + jsdom + Testing Library, API bi gia lap): PrivacyCard.
 * Chay: cd frontend && npx vitest run src/components/settings/PrivacyCard.test.tsx
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PrivacyCard } from "./PrivacyCard";
import { accountService } from "@/services/accountService";
import { useAuthStore } from "@/stores/useAuthStore";
import type { User } from "@/types";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/services/accountService", () => ({
  accountService: { exportAll: vi.fn(), scheduleDeletion: vi.fn(), cancelDeletion: vi.fn(), deletionStatus: vi.fn() },
}));
vi.mock("@/services/reportService", () => ({ downloadBlob: vi.fn() }));

const fetchMe = vi.fn();
const setUser = (over: Partial<User> = {}) =>
  useAuthStore.setState({ user: { id: 1, email: "a@b.c", displayName: "A", ...over } as User, fetchMe } as never);

beforeEach(() => vi.clearAllMocks());

describe("PrivacyCard", () => {
  it("xoá tài khoản: phải gõ XOA mới bấm được, gửi kèm mật khẩu", async () => {
    setUser();
    vi.mocked(accountService.scheduleDeletion).mockResolvedValue({ scheduledAt: "2026-12-12T00:00:00Z", graceDays: 7 });
    render(<PrivacyCard />);
    await userEvent.click(screen.getByRole("button", { name: /Xoá tài khoản/ }));
    const submit = screen.getByRole("button", { name: "Hẹn xoá sau 7 ngày" });
    expect(submit).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Mật khẩu"), "Secret#123");
    await userEvent.type(screen.getByLabelText("Gõ XOA để xác nhận"), "xoa");
    await userEvent.click(submit);
    expect(accountService.scheduleDeletion).toHaveBeenCalledWith({ confirm: "xoa", password: "Secret#123" });
    expect(fetchMe).toHaveBeenCalled();
  });

  it("đang chờ xoá: hiện thời điểm và nút huỷ", async () => {
    setUser({ deletionScheduledAt: "2026-12-12T03:00:00Z" });
    vi.mocked(accountService.cancelDeletion).mockResolvedValue({ scheduledAt: null, graceDays: 7 });
    render(<PrivacyCard />);
    expect(screen.getByRole("status")).toHaveTextContent("xoá vĩnh viễn");
    await userEvent.click(screen.getByRole("button", { name: "Huỷ xoá tài khoản" }));
    expect(accountService.cancelDeletion).toHaveBeenCalled();
  });
});
