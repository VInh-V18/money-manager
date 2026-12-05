/**
 * Kiem thu giao dien (Vitest + jsdom + Testing Library, API bi gia lap): NetWorthPage.
 * Chay: cd frontend && npx vitest run src/pages/NetWorthPage.test.tsx
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import NetWorthPage from "./NetWorthPage";
import { netWorthService, type NetWorthOverview } from "@/services/netWorthService";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/services/netWorthService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/netWorthService")>();
  return { ...actual, netWorthService: { overview: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() } };
});
const nw = vi.mocked(netWorthService);

const overview: NetWorthOverview = {
  current: {
    currency: "VND",
    wallets: 10_000_000,
    assets: 2_000_000_000,
    receivables: 400_000,
    liabilities: 1_200_000_000,
    payables: 300_000,
    totalAssets: 2_010_400_000,
    totalLiabilities: 1_200_300_000,
    netWorth: 810_100_000,
    byCategory: { real_estate: 2_000_000_000, mortgage: 1_200_000_000 },
    unconverted: ["EUR"],
    ratesAsOf: null,
  },
  items: [
    { id: 1, kind: "asset", category: "real_estate", name: "Căn hộ", currency: "VND", value: 2_000_000_000, note: null, isActive: true, valueUpdatedAt: new Date().toISOString(), createdAt: "" },
    { id: 2, kind: "liability", category: "mortgage", name: "Vay mua nhà", currency: "VND", value: 1_200_000_000, note: null, isActive: true, valueUpdatedAt: "2020-01-01T00:00:00Z", createdAt: "" },
  ],
  history: [{ month: "2026-12", netWorth: 810_100_000, totalAssets: 2_010_400_000, totalLiabilities: 1_200_300_000 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  nw.overview.mockResolvedValue(overview);
});

describe("NetWorthPage", () => {
  it("hiện tài sản ròng, cảnh báo tiền chưa quy đổi và mục lâu chưa cập nhật", async () => {
    render(<NetWorthPage />);
    expect(await screen.findByText("810.100.000 ₫")).toBeInTheDocument();
    expect(screen.getByText(/Chưa có tỷ giá cho EUR/)).toBeInTheDocument();
    expect(screen.getByText(/nên cập nhật lại giá trị/)).toBeInTheDocument();
    expect(screen.getByText(/Biểu đồ hiện từ tháng thứ hai/)).toBeInTheDocument();
  });

  it("thêm tài sản mới", async () => {
    nw.create.mockResolvedValue(overview.items[0]);
    render(<NetWorthPage />);
    await screen.findByText("810.100.000 ₫");
    await userEvent.click(screen.getAllByRole("button", { name: /Thêm/ })[0]);
    await userEvent.type(screen.getByLabelText("Tên"), "Xe máy");
    await userEvent.type(screen.getByLabelText("Giá trị hiện tại"), "30000000");
    await userEvent.click(screen.getByRole("button", { name: "Thêm" }));
    expect(nw.create).toHaveBeenCalledWith({ kind: "asset", category: "real_estate", name: "Xe máy", value: 30_000_000, currency: "VND", note: null });
  });
});
