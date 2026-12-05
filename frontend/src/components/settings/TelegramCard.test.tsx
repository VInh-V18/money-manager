/**
 * Kiem thu giao dien (Vitest + jsdom + Testing Library, API bi gia lap): TelegramCard.
 * Chay: cd frontend && npx vitest run src/components/settings/TelegramCard.test.tsx
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TelegramCard } from "./TelegramCard";
import { telegramService, type TelegramStatus } from "@/services/telegramService";
import { openExternal } from "@/lib/native";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/native", () => ({ openExternal: vi.fn() }));
vi.mock("@/services/telegramService", () => ({ telegramService: { status: vi.fn(), link: vi.fn(), update: vi.fn(), unlink: vi.fn() } }));
const tg = vi.mocked(telegramService);

const status = (over: Partial<TelegramStatus> = {}): TelegramStatus => ({
  enabled: true,
  botUsername: "mm_bot",
  linked: false,
  username: null,
  firstName: null,
  notify: true,
  linkedAt: null,
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe("TelegramCard", () => {
  it("máy chủ chưa bật bot -> chỉ hiện hướng dẫn", async () => {
    tg.status.mockResolvedValue(status({ enabled: false }));
    render(<TelegramCard />);
    expect(await screen.findByText(/chưa bật bot Telegram/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Kết nối Telegram/ })).not.toBeInTheDocument();
  });

  it("kết nối: tạo deep link, mở Telegram, hiện hướng dẫn bấm Start", async () => {
    tg.status.mockResolvedValue(status());
    tg.link.mockResolvedValue({ deepLink: "https://t.me/mm_bot?start=abc123abc123", expiresAt: "2026-12-05T10:00:00Z" });
    render(<TelegramCard />);
    await userEvent.click(await screen.findByRole("button", { name: /Kết nối Telegram/ }));
    expect(openExternal).toHaveBeenCalledWith("https://t.me/mm_bot?start=abc123abc123");
    expect(await screen.findByRole("status")).toHaveTextContent("bấm Start");
  });

  it("đã kết nối: bật/tắt thông báo", async () => {
    tg.status.mockResolvedValue(status({ linked: true, username: "vinh" }));
    tg.update.mockResolvedValue(status({ linked: true, username: "vinh", notify: false }));
    render(<TelegramCard />);
    expect(await screen.findByText("@vinh")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Gửi thông báo qua Telegram"));
    expect(tg.update).toHaveBeenCalledWith({ notify: false });
  });
});
