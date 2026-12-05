/** Bang mau / bo icon dung chung cho cac form (vi, danh muc, muc tieu, mau giao dich) */

export const PICKER_COLORS = [
  "#EF4444",
  "#F97316",
  "#F59E0B",
  "#10B981",
  "#14B8A6",
  "#0EA5E9",
  "#3B82F6",
  "#A855F7",
  "#EC4899",
  "#6B7280",
] as const;

export const WALLET_ICONS = ["wallet", "banknote", "credit-card", "landmark", "smartphone", "piggy-bank", "trending-up"] as const;
export const GOAL_ICONS = ["target", "plane", "home", "car", "graduation-cap", "heart", "gift", "rocket"] as const;
export const TEMPLATE_ICONS = ["coffee", "cup-soda", "utensils", "fuel", "shopping-cart", "bus", "bike", "pizza"] as const;
export const CATEGORY_ICONS = [
  "utensils", "car", "home", "book", "music", "shopping-cart", "heart-pulse",
  "users", "credit-card", "briefcase", "gift", "clock", "laptop", "shopping-bag",
] as const;

/** Mau mac dinh khi tao vi / muc tieu / mau giao dich moi */
export const DEFAULT_COLOR = "#3B82F6";
