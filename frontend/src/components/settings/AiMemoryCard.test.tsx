/**
 * Kiem thu giao dien (Vitest + jsdom + Testing Library, API bi gia lap): AiMemoryCard.
 * Chay: cd frontend && npx vitest run src/components/settings/AiMemoryCard.test.tsx
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AiMemoryCard } from "./AiMemoryCard";
import { aiService, type AiMemory } from "@/services/aiService";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/services/aiService", () => ({
  aiService: { listMemories: vi.fn(), addMemory: vi.fn(), deleteMemory: vi.fn(), clearMemories: vi.fn() },
}));
const mocked = vi.mocked(aiService);

const memory = (id: number, content: string, source: AiMemory["source"] = "agent"): AiMemory => ({
  id,
  content,
  category: "fact",
  source,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
});

beforeEach(() => vi.clearAllMocks());

describe("AiMemoryCard", () => {
  it("liệt kê điều AI đã nhớ, thêm mới và xóa", async () => {
    mocked.listMemories.mockResolvedValue([memory(1, "Lương về ngày 10 hằng tháng")]);
    mocked.addMemory.mockResolvedValue(memory(2, "Đang tiết kiệm mua xe", "user"));
    mocked.deleteMemory.mockResolvedValue(true);
    render(<AiMemoryCard />);

    expect(await screen.findByText("Lương về ngày 10 hằng tháng")).toBeInTheDocument();
    expect(screen.getByText("1/50")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Điều cần ghi nhớ"), "Đang tiết kiệm mua xe");
    await userEvent.click(screen.getByRole("button", { name: /Thêm/ }));
    expect(mocked.addMemory).toHaveBeenCalledWith("Đang tiết kiệm mua xe", "fact");
    expect(await screen.findByText("Đang tiết kiệm mua xe")).toBeInTheDocument();
    expect(screen.getByLabelText("Điều cần ghi nhớ")).toHaveValue("");

    await userEvent.click(screen.getByRole("button", { name: "Xóa: Lương về ngày 10 hằng tháng" }));
    expect(mocked.deleteMemory).toHaveBeenCalledWith(1);
    await waitFor(() => expect(screen.queryByText("Lương về ngày 10 hằng tháng")).not.toBeInTheDocument());
  });

  it("xóa lỗi thì khôi phục lại mục trong danh sách", async () => {
    mocked.listMemories.mockResolvedValue([memory(1, "Thích báo cáo ngắn")]);
    mocked.deleteMemory.mockRejectedValue(new Error("Mất mạng"));
    render(<AiMemoryCard />);
    await userEvent.click(await screen.findByRole("button", { name: "Xóa: Thích báo cáo ngắn" }));
    expect(await screen.findByText("Thích báo cáo ngắn")).toBeInTheDocument();
  });

  it("chưa có gì thì hiện gợi ý, không hiện nút xóa tất cả", async () => {
    mocked.listMemories.mockResolvedValue([]);
    render(<AiMemoryCard />);
    expect(await screen.findByText(/Chưa ghi nhớ điều gì/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Xóa tất cả" })).not.toBeInTheDocument();
  });
});
