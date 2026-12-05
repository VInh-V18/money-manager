// ===== Common =====
export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
  errors?: Array<{ field: string; message: string }>;
}

/** Thong tin phan trang backend tra kem danh sach */
export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** Danh sach co phan trang: items + pagination */
export interface PaginatedResult<T> {
  items: T[];
  pagination: Pagination;
}

// ===== User / Auth =====
export interface User {
  id: number;
  username: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  phone: string | null;
  isVerified: boolean;
  role: "USER" | "ADMIN" | "SUPER_ADMIN" | "PREMIUM_USER" | "SUPPORT" | "AUDITOR";
  defaultCurrency: string;
  /** tien te quy doi cho tong so du / bao cao / ngan sach */
  baseCurrency?: string;
  timezone: string;
  twoFactorEnabled?: boolean;
  /** da yeu cau xoa tai khoan: thoi diem xoa vinh vien (huy duoc truoc do) */
  deletionScheduledAt?: string | null;
  createdAt: string;
}

/** Passkey da dang ky (Cai dat -> Bao mat) */
export interface PasskeyInfo {
  id: number;
  name: string;
  deviceType: string | null;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

/** 1 phien dang nhap / thiet bi (Cai dat -> Thiet bi) */
export interface AuthSession {
  id: number;
  deviceName: string | null;
  browser: string | null;
  os: string | null;
  ipAddress: string | null;
  lastActiveAt: string | null;
  expiresAt: string;
  createdAt: string;
  isCurrent: boolean;
}

/** 1 lan dang nhap thanh cong / that bai */
export interface LoginHistory {
  id: number;
  userId: number | null;
  email: string | null;
  status:
    | "SUCCESS"
    | "FAILED_PASSWORD"
    | "FAILED_USER"
    | "LOCKED"
    | "FAILED_2FA"
    | "OAUTH_SUCCESS"
    | "OAUTH_FAILED"
    | "PASSKEY_SUCCESS"
    | "PASSKEY_FAILED";
  reason: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  deviceName: string | null;
  browser: string | null;
  os: string | null;
  createdAt: string;
}

/** 1 dong nhat ky hoat dong (nhan tieng Viet: lib/activityLabels.ts) */
export interface ActivityLog {
  id: number;
  userId: number;
  action: string;
  entityType: string;
  entityId: number | null;
  payload: unknown;
  ipAddress: string | null;
  createdAt: string;
  User?: Pick<User, "id" | "email" | "displayName">;
}

/** Gop y / bao loi nguoi dung gui */
export interface Feedback {
  id: number;
  userId: number;
  type: "feedback" | "bug" | "feature_request";
  title: string;
  message: string;
  status: "open" | "reviewing" | "resolved" | "closed";
  createdAt: string;
}

// ===== Wallet =====
export type WalletType =
  | "cash"
  | "bank"
  | "ewallet"
  | "saving"
  | "investment"
  | "other";

/** Vi (bang wallets). balance la so du hien tai theo loai tien cua vi; DECIMAL co the ve dang chuoi */
export interface Wallet {
  id: number;
  userId: number;
  name: string;
  type: WalletType;
  balance: string | number;
  initialBalance: string | number;
  currency: string;
  color: string;
  icon: string;
  note: string | null;
  isActive: boolean;
  lowBalanceThreshold: string | number | null;
  lowBalanceLastNotifiedAt: string | null;
  excludeFromTotal: boolean;
  lastReconciledAt?: string | null;
  createdAt: string;
}

/** Vi nguoi khac chia se cho minh */
export interface SharedWallet extends Wallet {
  shared: true;
  sharedRole: "editor" | "viewer";
  membershipId: number;
  owner: { id: number; displayName: string } | null;
}

/** Vi kem danh sach giao dich (trang chi tiet vi) */
export interface WalletWithTransactions extends Wallet {
  Transactions?: Transaction[];
}

/** 1 lan so du vi thay doi (truoc / thay doi / sau / ly do) */
export interface WalletBalanceHistory {
  id: number;
  userId: number;
  walletId: number;
  beforeBalance: string | number;
  amountChanged: string | number;
  afterBalance: string | number;
  reason: string;
  referenceType: string | null;
  referenceId: number | null;
  createdAt: string;
}

// ===== Category =====
export type CategoryType = "income" | "expense";

/** Danh muc thu / chi, co the co danh muc con */
export interface Category {
  id: number;
  userId: number;
  parentId: number | null;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  monthlyBudget: string | number | null;
  isSystem: boolean;
  sortOrder: number;
  children?: Category[];
}

// ===== Transaction =====
export type TransactionSubType =
  | "regular"
  | "daily_wage"
  | "hourly_wage"
  | "bonus"
  | "freelance"
  | "salary"
  | "gift"
  | "refund"
  | "fixed"
  | "transfer_fee"
  | "other";

/** Giao dich thu / chi. amount theo tien cua vi; baseAmount da quy doi ve tien te chinh */
export interface Transaction {
  id: number;
  userId: number;
  walletId: number;
  categoryId: number | null;
  type: CategoryType;
  subType: TransactionSubType;
  amount: string | number;
  description: string | null;
  note: string | null;
  transactionDate: string;
  transactionTime: string | null;
  receiptUrl: string | null;
  idempotencyKey: string | null;
  checksum: string | null;
  fixedExpenseId: number | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  deletedAt?: string | null;
  Wallet?: Wallet;
  /** vi chia se: thanh vien da ghi giao dich nay */
  createdBy?: { id: number; displayName: string } | null;
  createdByUserId?: number | null;
  Category?: Category;
}

// ===== Budget =====
export type BudgetPeriod = "daily" | "weekly" | "monthly" | "yearly" | "custom";

/** Ngan sach kem so lieu tinh san (da chi, con lai, % da dung, canh bao / vuot) */
export interface Budget {
  id: number;
  userId: number;
  categoryId: number | null;
  name: string;
  amount: string | number;
  period: BudgetPeriod;
  startDate: string;
  endDate: string | null;
  warnThreshold: number;
  strictMode: boolean;
  isActive: boolean;
  // tinh boi backend
  spent?: number;
  limit?: number;
  remaining?: number;
  usedPercent?: number;
  isExceeded?: boolean;
  isWarning?: boolean;
  periodFrom?: string;
  periodTo?: string;
  Category?: Category;
}

/** Tong hop moi ngan sach (trang Ngan sach) */
export interface BudgetSummary {
  totalLimit: number;
  totalSpent: number;
  totalRemaining: number;
  count: number;
  exceeded: number;
  warning: number;
  items: Budget[];
}

// ===== FixedExpense =====
export interface FixedExpense {
  id: number;
  userId: number;
  walletId: number;
  categoryId: number | null;
  name: string;
  amount: string | number;
  frequency: BudgetPeriod;
  customIntervalDays: number | null;
  dayOfMonth: number | null;
  dayOfWeek: number | null;
  startDate: string;
  endDate: string | null;
  nextDueDate: string;
  lastGeneratedDate: string | null;
  autoDeduct: boolean;
  remindDaysBefore: number;
  isActive: boolean;
  note: string | null;
  Wallet?: Wallet;
  Category?: Category;
}

// ===== Goal =====
export interface Goal {
  id: number;
  userId: number;
  walletId: number | null;
  name: string;
  targetAmount: string | number;
  currentAmount: string | number;
  targetDate: string | null;
  startDate: string;
  icon: string;
  color: string;
  status: "active" | "completed" | "cancelled";
  progress?: number;
  remaining?: number;
  daysLeft?: number | null;
  suggestedDaily?: number | null;
}

// ===== Debt =====
export interface Debt {
  id: number;
  userId: number;
  walletId: number | null;
  type: "owed_by_me" | "owed_to_me";
  personName: string;
  personPhone: string | null;
  amount: string | number;
  paidAmount: string | number;
  borrowedDate: string;
  dueDate: string | null;
  status: "active" | "paid" | "overdue";
  note: string | null;
  lastDueNotifiedDate: string | null;
  interestRate: string | number | null;
  interestType: "none" | "simple" | "compound";
  remaining?: number;
  interest?: number;
  totalWithInterest?: number;
  remainingWithInterest?: number;
}

// ===== Template =====
export interface ExpenseTemplate {
  id: number;
  userId: number;
  walletId: number | null;
  categoryId: number | null;
  name: string;
  defaultAmount: string | number | null;
  type: CategoryType;
  icon: string;
  color: string;
  defaultNote: string | null;
  isPinned: boolean;
  sortOrder: number;
  usageCount: number;
  Wallet?: Wallet;
  Category?: Category;
}

// ===== Notification =====
export type NotificationType =
  | "budget_warning"
  | "budget_exceeded"
  | "low_balance"
  | "fixed_expense_due"
  | "fixed_expense_generated"
  | "abnormal_spending"
  | "goal_progress"
  | "debt_due"
  | "remind_log"
  | "system"
  | "bank_transaction";

/** Thong bao trong app (chuong) */
export interface Notification {
  id: number;
  userId: number;
  type: NotificationType;
  title: string;
  message: string;
  severity: "info" | "warning" | "danger" | "success";
  relatedEntity: { entityType: string; entityId: number } | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

/** Cai dat thong bao cua nguoi dung */
export interface NotificationPreference {
  id: number;
  userId: number;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  remindLogEnabled: boolean;
  remindLogTime: string;
  lastRemindLogDate: string | null;
  typePreferences: Record<NotificationType, boolean>;
  reportEmailFrequency: ReportEmailFrequency;
  pushEnabled?: boolean;
  lastWeeklyReportAt?: string | null;
  lastMonthlyReportAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Tan suat bao cao email: tat / hang tuan / hang thang / ca hai */
export type ReportEmailFrequency = "off" | "weekly" | "monthly" | "both";

// ===== Report =====
export interface FinancialHealth {
  score: number;
  level: "good" | "fair" | "watch" | "risk";
  totalBalance: number;
  savingRate: number;
  exceededBudgets: number;
  warningBudgets: number;
  overdueDebts: number;
  lowWallets: number;
  negativeWallets: number;
  suggestions: string[];
}

/** Du lieu trang tong quan (dashboard) */
export interface OverviewData {
  totalBalance: number;
  baseCurrency?: string;
  balancesByCurrency?: Record<string, number>;
  unconvertedCurrencies?: string[];
  todayIncome: number;
  todayExpense: number;
  monthIncome: number;
  monthExpense: number;
  monthNet: number;
  savingRate: number;
  daysLeftInMonth: number;
  suggestedDailySpend: number;
  financialHealth: FinancialHealth;
  recentTransactions: Transaction[];
}

/** Bao cao theo khoang ngay: tong thu chi, theo danh muc, khoan chi lon nhat, suc khoe tai chinh */
export interface RangeReport {
  range: { from: string; to: string };
  summary: {
    income: number;
    expense: number;
    net: number;
    incomeCount: number;
    expenseCount: number;
    savingRate: number;
  };
  financialHealth: {
    score: number;
    level: "good" | "fair" | "watch" | "risk";
    totalBalance: number;
    savingRate: number;
    exceededBudgets: number;
    warningBudgets: number;
    overdueDebts: number;
    lowWallets: number;
    negativeWallets: number;
    suggestions: string[];
  };
  byCategory: Array<{
    categoryId: number;
    type: CategoryType;
    total: number;
    count: number;
    category: Category;
  }>;
  topTransactions: Transaction[];
}

/** Thu / chi cua 1 ngay (bieu do) */
export interface DailyStat {
  date: string;
  income: number;
  expense: number;
}

/** Thu / chi cua 1 tuan (thu 2 - CN) */
export interface WeeklyStat {
  weekStart: string;
  weekEnd: string;
  income: number;
  expense: number;
  net: number;
}

/** So sanh thang nay voi thang truoc */
export interface MonthlyComparison {
  current: {
    income: number;
    expense: number;
    range: { from: string; to: string };
  };
  previous: {
    income: number;
    expense: number;
    range: { from: string; to: string };
  };
  change: {
    income: number;
    expense: number;
  };
}

/** Du bao chi tieu cuoi thang */
export interface ForecastData {
  monthExpenseSoFar: number;
  monthIncomeSoFar: number;
  avgDailyExpense: number;
  daysPassed: number;
  daysLeft: number;
  projectedMonthExpense: number;
  projectedRemainingByMonthEnd: number;
}
