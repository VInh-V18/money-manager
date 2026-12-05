/**
 * Quan he giua cac model - mot noi duy nhat. Them model moi co khoa ngoai: khai bao o day.
 * Luu y: `constraints: false` cho quan he "mem" (khong tao FK) - vd bang tao sau / tham chieu tuy chon.
 * @param {Record<string, any>} models
 */
export const defineAssociations = (models) => {
  const { User, RefreshToken, Otp, Wallet, Category, Transaction, FixedExpense, ExpenseTemplate, Budget, FinancialGoal, Debt, WalletTransfer, Notification, ActivityLog, LoginHistory, WalletBalanceHistory, Feedback, NotificationPreference, TwoFactorBackupCode, AiChatSession, AiChatMessage, AiPendingAction, StoredFile, WalletReconciliation, RecurringDismissal, WalletMember, AiMemory, Passkey, PushSubscription, CategoryRule, BankConnection, BankEvent, BankAccount, BillSplit, TelegramAccount, NetWorthItem, NetWorthSnapshot } = models;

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
};
