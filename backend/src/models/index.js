/**
 * Diem nap tat ca model Sequelize: dinh nghia moi bang, noi quan he (associations.js) roi export tung model.
 * Noi khac chi can `import { User, Wallet, ... } from "../models/index.js"`.
 */

import sequelize from "../config/database.js";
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
import { defineAssociations } from "./associations.js";

/*
 * Dang ky model. Them model moi:
 *   1. tao file dinh nghia (src/models/<Ten>.js, sequelize.define("<Ten>", ...))
 *   2. them vao DEFINERS va danh sach export ben duoi
 *   3. khai bao quan he trong associations.js
 *   4. bang moi do sync() tao; them cot cho bang cu -> migration (src/migrations)
 */
const DEFINERS = [
  UserModel,
  RefreshTokenModel,
  OtpModel,
  WalletModel,
  CategoryModel,
  TransactionModel,
  FixedExpenseModel,
  ExpenseTemplateModel,
  BudgetModel,
  FinancialGoalModel,
  DebtModel,
  WalletTransferModel,
  NotificationModel,
  ActivityLogModel,
  LoginHistoryModel,
  WalletBalanceHistoryModel,
  FeedbackModel,
  NotificationPreferenceModel,
  TwoFactorBackupCodeModel,
  AiChatSessionModel,
  AiChatMessageModel,
  AiPendingActionModel,
  StoredFileModel,
  JobRunModel,
  WalletReconciliationModel,
  ExchangeRateModel,
  RecurringDismissalModel,
  WalletMemberModel,
  AiMemoryModel,
  PasskeyModel,
  PasskeyChallengeModel,
  PushSubscriptionModel,
  CategoryRuleModel,
  BankConnectionModel,
  BankEventModel,
  BankAccountModel,
  BillSplitModel,
  TelegramAccountModel,
  NetWorthItemModel,
  NetWorthSnapshotModel,
];

// Goi tung ham dinh nghia voi ket noi chung -> { User: Model, Wallet: Model, ... }
const models = Object.fromEntries(
  DEFINERS.map((define) => {
    const model = define(sequelize);
    return [model.name, model];
  })
);
// Noi quan he (hasMany/belongsTo) sau khi moi model da ton tai
defineAssociations(models);

export const {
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
} = models;

export { sequelize };
export { syncModels } from "./schema.js";
