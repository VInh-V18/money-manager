/**
 * Kiem thu giao dien (Vitest + jsdom + Testing Library, API bi gia lap): CategoryRulesSection.
 * Chay: cd frontend && npx vitest run src/components/category/CategoryRulesSection.test.tsx
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CategoryRulesSection } from "./CategoryRulesSection";
import { categoryRuleService, type CategoryRule } from "@/services/categoryRuleService";
import { walletService } from "@/services/walletService";
import type { Category } from "@/types";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/services/categoryRuleService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/categoryRuleService")>();
  return {
    ...actual,
    categoryRuleService: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), clearLearned: vi.fn(), test: vi.fn(), apply: vi.fn() },
  };
});
vi.mock("@/services/walletService", () => ({ walletService: { list: vi.fn() } }));
const rules = vi.mocked(categoryRuleService);

const category = (id: number, name: string): Category => ({
  id,
  userId: 1,
  parentId: null,
  name,
  type: "expense",
  icon: "car",
  color: "#3B82F6",
  monthlyBudget: null,
  isSystem: false,
  sortOrder: 0,
});

const rule = (over: Partial<CategoryRule>): CategoryRule => ({
  id: 1,
  categoryId: 10,
  category: { id: 10, name: "Di chuyển", icon: "car", color: "#3B82F6" },
  type: "expense",
  matchType: "contains",
  pattern: "grab",
  label: "Grab",
  minAmount: null,
  maxAmount: null,
  walletId: null,
  priority: 100,
  source: "user",
  isActive: true,
  hitCount: 3,
  lastHitAt: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(walletService.list).mockResolvedValue({ wallets: [], totalBalance: 0 });
});

describe("CategoryRulesSection", () => {
  it("liệt kê quy tắc của tôi, ẩn quy tắc tự học sau nút, thử một mô tả", async () => {
    rules.list.mockResolvedValue([
      rule({}),
      rule({ id: 2, source: "learned", matchType: "starts_with", pattern: "tien dien", label: "Tiền điện tháng 11", category: { id: 11, name: "Điện nước", icon: "home", color: "#F59E0B" }, categoryId: 11, hitCount: 0 }),
    ]);
    rules.test.mockResolvedValue({ ruleId: 1, categoryId: 10, type: "expense", source: "user", category: { id: 10, name: "Di chuyển", type: "expense", icon: "car", color: "#3B82F6" } });
    render(<CategoryRulesSection type="expense" categories={[category(10, "Di chuyển"), category(11, "Điện nước")]} />);

    expect(await screen.findByText("“Grab”")).toBeInTheDocument();
    expect(screen.getByText("đã dùng 3 lần")).toBeInTheDocument();
    expect(screen.queryByText("“tien dien”")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Tự học/ }));
    expect(screen.getByText("“tien dien”")).toBeInTheDocument();
    expect(screen.getByText(/Học từ “Tiền điện tháng 11”/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Thử một mô tả"), "Grab về nhà");
    await userEvent.click(screen.getByRole("button", { name: /Thử/ }));
    expect(rules.test).toHaveBeenCalledWith({ description: "Grab về nhà", type: "expense" });
    expect(await screen.findByRole("status")).toHaveTextContent("Di chuyển (quy tắc của bạn)");
  });

  it("phân loại giao dịch cũ: xem trước rồi mới ghi", async () => {
    rules.list.mockResolvedValue([rule({})]);
    rules.apply.mockResolvedValueOnce({ scanned: 12, updated: 5, dryRun: true, message: "" });
    rules.apply.mockResolvedValueOnce({ scanned: 12, updated: 5, dryRun: false, message: "Đã phân loại 5/12" });
    render(<CategoryRulesSection type="expense" categories={[category(10, "Di chuyển")]} />);
    await screen.findByText("“Grab”");

    await userEvent.click(screen.getByRole("button", { name: /Phân loại giao dịch cũ/ }));
    expect(rules.apply).toHaveBeenLastCalledWith({ dryRun: true });
    expect(await screen.findByText(/5\/12 giao dịch chưa có danh mục/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Phân loại" }));
    await waitFor(() => expect(rules.apply).toHaveBeenLastCalledWith({}));
  });
});
