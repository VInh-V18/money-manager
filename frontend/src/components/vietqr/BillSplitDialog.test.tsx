/**
 * Kiem thu giao dien (Vitest + jsdom + Testing Library, API bi gia lap): BillSplitDialog.
 * Chay: cd frontend && npx vitest run src/components/vietqr/BillSplitDialog.test.tsx
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BillSplitDialog } from "./BillSplitDialog";
import { vietQrService, type BillSplit } from "@/services/vietQrService";
import { categoryService, walletService } from "@/services/walletService";
import type { Wallet } from "@/types";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/services/vietQrService", () => ({ vietQrService: { createSplit: vi.fn() } }));
vi.mock("@/services/walletService", () => ({ walletService: { list: vi.fn() }, categoryService: { list: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(walletService.list).mockResolvedValue({ wallets: [{ id: 3, name: "Ví chính", isActive: true, currency: "VND" } as Wallet], totalBalance: 0 });
  vi.mocked(categoryService.list).mockResolvedValue([]);
});

describe("BillSplitDialog", () => {
  it("chia đều: xem trước phần mỗi người (phần lẻ người trả chịu) rồi gửi đúng dữ liệu", async () => {
    const created = { id: 1, participants: [{}, {}] } as unknown as BillSplit;
    vi.mocked(vietQrService.createSplit).mockResolvedValue(created);
    const onCreated = vi.fn();
    render(<BillSplitDialog open onOpenChange={() => {}} onCreated={onCreated} />);

    await userEvent.type(screen.getByLabelText("Hoá đơn"), "Lẩu");
    await userEvent.type(screen.getByLabelText("Tổng tiền"), "100000");
    await userEvent.type(screen.getByLabelText("Tên người 1"), "Lan");
    await userEvent.click(screen.getByRole("button", { name: /Thêm người/ }));
    await userEvent.type(screen.getByLabelText("Tên người 2"), "Minh");

    expect(screen.getAllByText("33.333 ₫")).toHaveLength(2);
    expect(screen.getByText("33.334 ₫")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Chia tiền" }));
    expect(vietQrService.createSplit).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Lẩu",
        totalAmount: 100000,
        walletId: 3,
        categoryId: null,
        mode: "equal",
        includeMe: true,
        participants: [{ name: "Lan" }, { name: "Minh" }],
      })
    );
    expect(onCreated).toHaveBeenCalledWith(created);
  });
});
