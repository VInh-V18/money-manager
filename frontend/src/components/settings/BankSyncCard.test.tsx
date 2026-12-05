/**
 * Kiem thu giao dien (Vitest + jsdom + Testing Library, API bi gia lap): BankSyncCard.
 * Chay: cd frontend && npx vitest run src/components/settings/BankSyncCard.test.tsx
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BankSyncCard } from "./BankSyncCard";
import { bankService, type BankConnection } from "@/services/bankService";
import { walletService } from "@/services/walletService";
import type { Wallet } from "@/types";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/services/bankService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/bankService")>();
  return {
    ...actual,
    bankService: { list: vi.fn(), create: vi.fn(), update: vi.fn(), rotate: vi.fn(), remove: vi.fn(), events: vi.fn(), retry: vi.fn() },
  };
});
vi.mock("@/services/walletService", () => ({ walletService: { list: vi.fn() } }));
const bank = vi.mocked(bankService);

const wallet = { id: 5, name: "VCB", currency: "VND", isActive: true } as Wallet;
const conn = (over: Partial<BankConnection> = {}): BankConnection => ({
  id: 1,
  provider: "sepay",
  name: "Vietcombank",
  tokenHint: "abcd",
  walletId: 5,
  accountMap: [],
  autoCategorize: true,
  matchManual: true,
  notify: true,
  isActive: true,
  eventCount: 2,
  lastEventAt: null,
  lastError: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(walletService.list).mockResolvedValue({ wallets: [wallet], totalBalance: 0 });
});

describe("BankSyncCard", () => {
  it("tạo kết nối -> hiện URL webhook một lần kèm hướng dẫn", async () => {
    bank.list.mockResolvedValue([]);
    bank.create.mockResolvedValue({ connection: conn(), token: "mmw_secret", webhookUrl: "https://api.example.com/api/bank-webhooks/sepay/mmw_secret" });
    render(<BankSyncCard />);
    await userEvent.click(await screen.findByRole("button", { name: /Thêm kết nối/ }));
    await userEvent.click(screen.getByRole("button", { name: "Tạo URL webhook" }));
    expect(bank.create).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "sepay", walletId: 5, accountMap: [], autoCategorize: true, matchManual: true, notify: true })
    );
    expect(await screen.findByLabelText("URL webhook")).toHaveValue("https://api.example.com/api/bank-webhooks/sepay/mmw_secret");
    expect(screen.getByText(/Mở mục WebHooks/)).toBeInTheDocument();
  });

  it("lịch sử biến động: hiện trạng thái và ghi lại khoản lỗi", async () => {
    bank.list.mockResolvedValue([conn({ lastError: "Ví \"VCB\" đã tắt" })]);
    bank.events.mockResolvedValue([
      {
        id: 9,
        externalId: "x",
        accountNumber: "0011",
        bankName: "VCB",
        type: "expense",
        amount: 150000,
        description: "GRAB",
        reference: null,
        balanceAfter: null,
        occurredDate: "2026-12-05",
        occurredTime: "14:02:37",
        status: "failed",
        walletId: 5,
        transactionId: null,
        error: "Ví \"VCB\" đã tắt",
        createdAt: "2026-12-05T07:02:37.000Z",
      },
    ]);
    bank.retry.mockResolvedValue({ status: "imported", transactionId: 3, message: "Đã ghi giao dịch" });
    render(<BankSyncCard />);
    expect(await screen.findByText(/Ví "VCB" đã tắt/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Lịch sử/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Lỗi")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Ghi lại giao dịch này" }));
    expect(bank.retry).toHaveBeenCalledWith(1, 9);
  });
});
