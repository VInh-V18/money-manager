import sequelize from "../config/database.js";
import { runMigrations } from "../utils/migrator.js";
import { logger } from "../utils/logger.js";

import UserModel from "./User.js";
import RefreshTokenModel from "./RefreshToken.js";
import OtpModel from "./Otp.js";
import WalletModel from "./Wallet.js";
import CategoryModel from "./Category.js";
import TransactionModel from "./Transaction.js";
import FixedExpenseModel from "./FixedExpense.js";
import ExpenseTemplateModel from "./ExpenseTemplate.js";
import BudgetModel from "./Budget.js";
import FinancialGoalModel from "./FinancialGoal.js";
import DebtModel from "./Debt.js";
import WalletTransferModel from "./WalletTransfer.js";
import NotificationModel from "./Notification.js";
import ActivityLogModel from "./ActivityLog.js";
import LoginHistoryModel from "./LoginHistory.js";
import WalletBalanceHistoryModel from "./WalletBalanceHistory.js";
import FeedbackModel from "./Feedback.js";
import NotificationPreferenceModel from "./NotificationPreference.js";
import TwoFactorBackupCodeModel from "./TwoFactorBackupCode.js";
import AiChatSessionModel from "./AiChatSession.js";
import AiChatMessageModel from "./AiChatMessage.js";
import AiPendingActionModel from "./AiPendingAction.js";
import StoredFileModel from "./StoredFile.js";
import JobRunModel from "./JobRun.js";
import WalletReconciliationModel from "./WalletReconciliation.js";
import ExchangeRateModel from "./ExchangeRate.js";
import RecurringDismissalModel from "./RecurringDismissal.js";
import WalletMemberModel from "./WalletMember.js";
import AiMemoryModel from "./AiMemory.js";
import PasskeyModel from "./Passkey.js";
import PasskeyChallengeModel from "./PasskeyChallenge.js";
import PushSubscriptionModel from "./PushSubscription.js";
import CategoryRuleModel from "./CategoryRule.js";
import BankConnectionModel from "./BankConnection.js";
import BankEventModel from "./BankEvent.js";
import BankAccountModel from "./BankAccount.js";
import BillSplitModel from "./BillSplit.js";
import TelegramAccountModel from "./TelegramAccount.js";
import NetWorthItemModel from "./NetWorthItem.js";
import NetWorthSnapshotModel from "./NetWorthSnapshot.js";

// 1. khoi tao tat ca model
const User = UserModel(sequelize);
const RefreshToken = RefreshTokenModel(sequelize);
const Otp = OtpModel(sequelize);
const Wallet = WalletModel(sequelize);
const Category = CategoryModel(sequelize);
const Transaction = TransactionModel(sequelize);
const FixedExpense = FixedExpenseModel(sequelize);
const ExpenseTemplate = ExpenseTemplateModel(sequelize);
const Budget = BudgetModel(sequelize);
const FinancialGoal = FinancialGoalModel(sequelize);
const Debt = DebtModel(sequelize);
const WalletTransfer = WalletTransferModel(sequelize);
const Notification = NotificationModel(sequelize);
const ActivityLog = ActivityLogModel(sequelize);
const LoginHistory = LoginHistoryModel(sequelize);
const WalletBalanceHistory = WalletBalanceHistoryModel(sequelize);
const Feedback = FeedbackModel(sequelize);
const NotificationPreference = NotificationPreferenceModel(sequelize);
const TwoFactorBackupCode = TwoFactorBackupCodeModel(sequelize);
const AiChatSession = AiChatSessionModel(sequelize);
const AiChatMessage = AiChatMessageModel(sequelize);
const AiPendingAction = AiPendingActionModel(sequelize);
const StoredFile = StoredFileModel(sequelize);
const JobRun = JobRunModel(sequelize);
const WalletReconciliation = WalletReconciliationModel(sequelize);
const ExchangeRate = ExchangeRateModel(sequelize);
const RecurringDismissal = RecurringDismissalModel(sequelize);
const WalletMember = WalletMemberModel(sequelize);
const AiMemory = AiMemoryModel(sequelize);
const Passkey = PasskeyModel(sequelize);
const PasskeyChallenge = PasskeyChallengeModel(sequelize);
const PushSubscription = PushSubscriptionModel(sequelize);
const CategoryRule = CategoryRuleModel(sequelize);
const BankConnection = BankConnectionModel(sequelize);
const BankEvent = BankEventModel(sequelize);
const BankAccount = BankAccountModel(sequelize);
const BillSplit = BillSplitModel(sequelize);
const TelegramAccount = TelegramAccountModel(sequelize);
const NetWorthItem = NetWorthItemModel(sequelize);
const NetWorthSnapshot = NetWorthSnapshotModel(sequelize);

// 2. dinh nghia quan he

// User -> nhieu thu khac (1-N)
User.hasMany(RefreshToken, { foreignKey: "userId", onDelete: "CASCADE" });
RefreshToken.belongsTo(User, { foreignKey: "userId" });

User.hasMany(Otp, { foreignKey: "userId", onDelete: "CASCADE" });
Otp.belongsTo(User, { foreignKey: "userId" });

User.hasMany(Wallet, { foreignKey: "userId", onDelete: "CASCADE" });
Wallet.belongsTo(User, { foreignKey: "userId" });

User.hasMany(Category, { foreignKey: "userId", onDelete: "CASCADE" });
Category.belongsTo(User, { foreignKey: "userId" });

User.hasMany(Transaction, { foreignKey: "userId", onDelete: "CASCADE" });
Transaction.belongsTo(User, { foreignKey: "userId" });

User.hasMany(FixedExpense, { foreignKey: "userId", onDelete: "CASCADE" });
FixedExpense.belongsTo(User, { foreignKey: "userId" });

User.hasMany(ExpenseTemplate, { foreignKey: "userId", onDelete: "CASCADE" });
ExpenseTemplate.belongsTo(User, { foreignKey: "userId" });

User.hasMany(Budget, { foreignKey: "userId", onDelete: "CASCADE" });
Budget.belongsTo(User, { foreignKey: "userId" });

User.hasMany(FinancialGoal, { foreignKey: "userId", onDelete: "CASCADE" });
FinancialGoal.belongsTo(User, { foreignKey: "userId" });

User.hasMany(Debt, { foreignKey: "userId", onDelete: "CASCADE" });
Debt.belongsTo(User, { foreignKey: "userId" });

User.hasMany(WalletTransfer, { foreignKey: "userId", onDelete: "CASCADE" });
WalletTransfer.belongsTo(User, { foreignKey: "userId" });

User.hasMany(Notification, { foreignKey: "userId", onDelete: "CASCADE" });
Notification.belongsTo(User, { foreignKey: "userId" });

User.hasMany(ActivityLog, { foreignKey: "userId", onDelete: "CASCADE" });
ActivityLog.belongsTo(User, { foreignKey: "userId" });

User.hasMany(LoginHistory, { foreignKey: "userId", onDelete: "SET NULL" });
LoginHistory.belongsTo(User, { foreignKey: "userId" });

User.hasMany(WalletBalanceHistory, { foreignKey: "userId", onDelete: "CASCADE" });
WalletBalanceHistory.belongsTo(User, { foreignKey: "userId" });

User.hasMany(Feedback, { foreignKey: "userId", onDelete: "CASCADE" });
Feedback.belongsTo(User, { foreignKey: "userId" });

User.hasOne(NotificationPreference, { foreignKey: "userId", onDelete: "CASCADE" });
NotificationPreference.belongsTo(User, { foreignKey: "userId" });

User.hasMany(TwoFactorBackupCode, { foreignKey: "userId", onDelete: "CASCADE" });
TwoFactorBackupCode.belongsTo(User, { foreignKey: "userId" });
User.hasMany(Passkey, { foreignKey: "userId", onDelete: "CASCADE" });
User.hasMany(PushSubscription, { foreignKey: "userId", onDelete: "CASCADE" });
User.hasMany(CategoryRule, { foreignKey: "userId", onDelete: "CASCADE" });
CategoryRule.belongsTo(User, { foreignKey: "userId" });
Category.hasMany(CategoryRule, { foreignKey: "categoryId", onDelete: "CASCADE" });
CategoryRule.belongsTo(Category, { foreignKey: "categoryId" });
User.hasMany(BankConnection, { foreignKey: "userId", onDelete: "CASCADE" });
BankConnection.belongsTo(User, { foreignKey: "userId" });
BankConnection.hasMany(BankEvent, { foreignKey: "connectionId", onDelete: "CASCADE" });
BankEvent.belongsTo(BankConnection, { foreignKey: "connectionId" });
BankEvent.belongsTo(Transaction, { foreignKey: "transactionId", constraints: false });
User.hasMany(BankAccount, { foreignKey: "userId", onDelete: "CASCADE" });
BankAccount.belongsTo(User, { foreignKey: "userId" });
User.hasMany(BillSplit, { foreignKey: "userId", onDelete: "CASCADE" });
BillSplit.belongsTo(User, { foreignKey: "userId" });
BillSplit.hasMany(Debt, { foreignKey: "billSplitId", as: "participants", constraints: false });
Debt.belongsTo(BillSplit, { foreignKey: "billSplitId", constraints: false });
User.hasOne(TelegramAccount, { foreignKey: "userId", onDelete: "CASCADE" });
TelegramAccount.belongsTo(User, { foreignKey: "userId" });
User.hasMany(NetWorthItem, { foreignKey: "userId", onDelete: "CASCADE" });
NetWorthItem.belongsTo(User, { foreignKey: "userId" });
User.hasMany(NetWorthSnapshot, { foreignKey: "userId", onDelete: "CASCADE" });
NetWorthSnapshot.belongsTo(User, { foreignKey: "userId" });
PushSubscription.belongsTo(User, { foreignKey: "userId" });
Passkey.belongsTo(User, { foreignKey: "userId" });

User.hasMany(AiChatSession, { foreignKey: "userId", onDelete: "CASCADE" });
AiChatSession.belongsTo(User, { foreignKey: "userId" });

AiChatSession.hasMany(AiChatMessage, { foreignKey: "sessionId", onDelete: "CASCADE" });
AiChatMessage.belongsTo(AiChatSession, { foreignKey: "sessionId" });

User.hasMany(AiPendingAction, { foreignKey: "userId", onDelete: "CASCADE" });
AiPendingAction.belongsTo(User, { foreignKey: "userId" });

User.hasMany(StoredFile, { foreignKey: "userId", onDelete: "CASCADE" });
StoredFile.belongsTo(User, { foreignKey: "userId" });

Wallet.hasMany(WalletReconciliation, { foreignKey: "walletId", onDelete: "CASCADE" });
WalletReconciliation.belongsTo(Wallet, { foreignKey: "walletId" });
User.hasMany(WalletReconciliation, { foreignKey: "userId", onDelete: "CASCADE" });
WalletReconciliation.belongsTo(User, { foreignKey: "userId" });

User.hasMany(RecurringDismissal, { foreignKey: "userId", onDelete: "CASCADE" });
RecurringDismissal.belongsTo(User, { foreignKey: "userId" });

User.hasMany(AiMemory, { foreignKey: "userId", onDelete: "CASCADE" });
AiMemory.belongsTo(User, { foreignKey: "userId" });

// Vi chia se
Wallet.hasMany(WalletMember, { foreignKey: "walletId", as: "members", onDelete: "CASCADE" });
WalletMember.belongsTo(Wallet, { foreignKey: "walletId" });
User.hasMany(WalletMember, { foreignKey: "userId", onDelete: "CASCADE" });
WalletMember.belongsTo(User, { foreignKey: "userId", as: "member" });
WalletMember.belongsTo(User, { foreignKey: "invitedByUserId", as: "invitedBy" });
Transaction.belongsTo(User, { foreignKey: "createdByUserId", as: "createdBy", constraints: false });

// Category - cay cha con (self reference)
Category.hasMany(Category, { foreignKey: "parentId", as: "children" });
Category.belongsTo(Category, { foreignKey: "parentId", as: "parent" });
Category.hasMany(Transaction, { foreignKey: "categoryId" });
Transaction.belongsTo(Category, { foreignKey: "categoryId" });
Category.hasMany(FixedExpense, { foreignKey: "categoryId" });
FixedExpense.belongsTo(Category, { foreignKey: "categoryId" });
Category.hasMany(ExpenseTemplate, { foreignKey: "categoryId" });
ExpenseTemplate.belongsTo(Category, { foreignKey: "categoryId" });
Category.hasMany(Budget, { foreignKey: "categoryId" });
Budget.belongsTo(Category, { foreignKey: "categoryId" });

// Wallet -> Transaction, FixedExpense, ExpenseTemplate, Goal
Wallet.hasMany(Transaction, { foreignKey: "walletId" });
Transaction.belongsTo(Wallet, { foreignKey: "walletId" });
Wallet.hasMany(FixedExpense, { foreignKey: "walletId" });
FixedExpense.belongsTo(Wallet, { foreignKey: "walletId" });
Wallet.hasMany(ExpenseTemplate, { foreignKey: "walletId" });
ExpenseTemplate.belongsTo(Wallet, { foreignKey: "walletId" });
Wallet.hasMany(FinancialGoal, { foreignKey: "walletId" });
FinancialGoal.belongsTo(Wallet, { foreignKey: "walletId" });
Wallet.hasMany(Debt, { foreignKey: "walletId" });
Debt.belongsTo(Wallet, { foreignKey: "walletId" });
Wallet.hasMany(WalletBalanceHistory, { foreignKey: "walletId" });
WalletBalanceHistory.belongsTo(Wallet, { foreignKey: "walletId" });

// WalletTransfer 2 vi
Wallet.hasMany(WalletTransfer, { foreignKey: "fromWalletId", as: "outgoingTransfers" });
WalletTransfer.belongsTo(Wallet, { foreignKey: "fromWalletId", as: "fromWallet" });
Wallet.hasMany(WalletTransfer, { foreignKey: "toWalletId", as: "incomingTransfers" });
WalletTransfer.belongsTo(Wallet, { foreignKey: "toWalletId", as: "toWallet" });

// FixedExpense -> Transaction (giao dich tu sinh)
FixedExpense.hasMany(Transaction, { foreignKey: "fixedExpenseId" });
Transaction.belongsTo(FixedExpense, { foreignKey: "fixedExpenseId" });

/**
 * Tao index neu chua co. Truoc day dung "CREATE INDEX IF NOT EXISTS" - chi MariaDB hieu,
 * MySQL 8 (Aiven, CI) bao loi cu phap va loi bi nuot -> index khong bao gio duoc tao.
 */
const ensureIndex = async (tableName, indexName, columns, { unique = false } = {}) => {
  try {
    const [rows] = await sequelize.query(
      "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1",
      { replacements: [tableName, indexName] }
    );
    if (rows.length) return;
    await sequelize.query(`CREATE ${unique ? "UNIQUE " : ""}INDEX \`${indexName}\` ON \`${tableName}\` (${columns.join(", ")})`);
  } catch (err) {
    logger.warn(`[DB] Không tạo được index ${indexName} trên ${tableName}: ${err.message}`);
  }
};

const ensureIndexes = async () => {
  await Promise.all([
    ensureIndex("budgets",          "idx_budgets_user_active",       ["`userId`", "`isActive`"]),
    ensureIndex("debts",            "idx_debts_user_status_due",     ["`userId`", "`status`", "`dueDate`"]),
    ensureIndex("financial_goals",  "idx_goals_user_status",         ["`userId`", "`status`"]),
    ensureIndex("notifications",    "idx_notifications_user_read",   ["`userId`", "`isRead`"]),
    ensureIndex("ai_chat_sessions", "idx_ai_sessions_user_updated",  ["`userId`", "`updatedAt`"]),
    ensureIndex("transactions",     "idx_tx_user_date_type",         ["`userId`", "`transactionDate`", "`type`"]),
    // cot them o migration 012 -> index tao SAU migration
    ensureIndex("debts",            "idx_debts_payment_code",        ["`userId`", "`paymentCode`"]),
    ensureIndex("debts",            "idx_debts_bill_split",          ["`billSplitId`"]),
  ]);
};

// 3. ham dong bo bang
export const syncModels = async ({ force = false } = {}) => {
  // Tạo bảng mới nếu chưa có (an toàn, không xóa cột)
  await sequelize.sync({ alter: false, force });
  // Chạy migration để thêm cột mới vào bảng đã có
  await runMigrations();
  await ensureIndexes();
  logger.info("✓ Đồng bộ bảng thành công");
};

export {
  sequelize,
  User,
  RefreshToken,
  Otp,
  Wallet,
  Category,
  Transaction,
  FixedExpense,
  ExpenseTemplate,
  Budget,
  FinancialGoal,
  Debt,
  WalletTransfer,
  Notification,
  ActivityLog,
  LoginHistory,
  WalletBalanceHistory,
  Feedback,
  NotificationPreference,
  TwoFactorBackupCode,
  AiChatSession,
  AiChatMessage,
  AiPendingAction,
  StoredFile,
  JobRun,
  WalletReconciliation,
  ExchangeRate,
  RecurringDismissal,
  WalletMember,
  AiMemory,
  Passkey,
  PasskeyChallenge,
  PushSubscription,
  CategoryRule,
  BankConnection,
  BankEvent,
  BankAccount,
  BillSplit,
  TelegramAccount,
  NetWorthItem,
  NetWorthSnapshot,
};

export default {
  sequelize,
  User,
  RefreshToken,
  Otp,
  Wallet,
  Category,
  Transaction,
  FixedExpense,
  ExpenseTemplate,
  Budget,
  FinancialGoal,
  Debt,
  WalletTransfer,
  Notification,
  ActivityLog,
  LoginHistory,
  WalletBalanceHistory,
  Feedback,
  NotificationPreference,
  TwoFactorBackupCode,
  AiChatSession,
  AiChatMessage,
  AiPendingAction,
  StoredFile,
  JobRun,
  WalletReconciliation,
  ExchangeRate,
  RecurringDismissal,
  WalletMember,
  AiMemory,
  Passkey,
  PasskeyChallenge,
  PushSubscription,
  CategoryRule,
  BankConnection,
  BankEvent,
  BankAccount,
  BillSplit,
  TelegramAccount,
  NetWorthItem,
  NetWorthSnapshot,
};
