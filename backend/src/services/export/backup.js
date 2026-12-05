/**
 * Sao luu / khoi phuc JSON toan bo du lieu nguoi dung. Khoi phuc chi nhan cac truong trong
 * danh sach cho phep (*_FIELDS), gioi han so dong, va chan khoi phuc lai cung 1 file (fingerprint).
 */
import { Op } from "sequelize";
import { ActivityLog, Budget, Category, Debt, ExpenseTemplate, FinancialGoal, FixedExpense, LoginHistory, Notification, Transaction, User, Wallet, WalletBalanceHistory, WalletTransfer } from "../../models/index.js";
import { badRequest, conflictError } from "../../utils/errors.js";
import { jsonFieldEquals } from "../../utils/sqlJson.js";
import { withTransaction } from "../../utils/dbTransaction.js";

/**
 * Backup JSON du lieu ca nhan cua user. Khong bao gom password/token/OTP.
 */
export const exportUserBackupJson = async (user) => {
  const userId = user.id;
  const [
    wallets,
    categories,
    transactions,
    budgets,
    goals,
    debts,
    fixedExpenses,
    templates,
    walletTransfers,
    notifications,
    activityLogs,
    loginHistory,
    walletBalanceHistories,
  ] = await Promise.all([
    Wallet.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    Category.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    Transaction.findAll({ where: { userId }, paranoid: false, order: [["transactionDate", "DESC"], ["id", "DESC"]] }),
    Budget.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    FinancialGoal.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    Debt.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    FixedExpense.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    ExpenseTemplate.findAll({ where: { userId }, paranoid: false, order: [["id", "ASC"]] }),
    WalletTransfer.findAll({ where: { userId }, order: [["id", "ASC"]] }),
    Notification.findAll({ where: { userId }, order: [["id", "ASC"]] }),
    ActivityLog.findAll({ where: { userId }, order: [["id", "ASC"]] }),
    LoginHistory.findAll({ where: { userId }, order: [["id", "ASC"]] }),
    WalletBalanceHistory.findAll({ where: { userId }, order: [["id", "ASC"]] }),
  ]);

  const safeUser = user.toJSON();
  delete safeUser.hashedPassword;
  delete safeUser.failedLoginCount;
  delete safeUser.lockedUntil;

  return {
    version: 1,
    app: "money-manager",
    exportedAt: new Date().toISOString(),
    user: safeUser,
    data: {
      wallets,
      categories,
      transactions,
      budgets,
      goals,
      debts,
      fixedExpenses,
      templates,
      walletTransfers,
      notifications,
      activityLogs,
      loginHistory,
      walletBalanceHistories,
    },
  };
};

/** Chi chep cac truong cho phep tu ban sao luu (khong de file JSON tu dat userId, id...) */
const pickFields = (source, fields, extra = {}) => {
  const output = { ...extra };
  for (const field of fields) {
    if (source?.[field] !== undefined) output[field] = source[field];
  }
  return output;
};

const WALLET_FIELDS = [
  "name",
  "type",
  "balance",
  "initialBalance",
  "currency",
  "color",
  "icon",
  "note",
  "isActive",
  "excludeFromTotal",
];
const CATEGORY_FIELDS = ["name", "type", "icon", "color", "monthlyBudget", "note", "isSystem", "sortOrder"];
const TRANSACTION_FIELDS = [
  "type",
  "subType",
  "amount",
  "description",
  "note",
  "transactionDate",
  "transactionTime",
  "receiptUrl",
  "metadata",
];
const BUDGET_FIELDS = [
  "name",
  "amount",
  "period",
  "startDate",
  "endDate",
  "warnThreshold",
  "strictMode",
  "isActive",
  "note",
];
const GOAL_FIELDS = [
  "name",
  "targetAmount",
  "currentAmount",
  "targetDate",
  "startDate",
  "icon",
  "color",
  "status",
  "note",
];
const DEBT_FIELDS = [
  "type",
  "personName",
  "personPhone",
  "amount",
  "paidAmount",
  "borrowedDate",
  "dueDate",
  "status",
  "note",
];
const FIXED_EXPENSE_FIELDS = [
  "name",
  "amount",
  "frequency",
  "customIntervalDays",
  "dayOfMonth",
  "dayOfWeek",
  "startDate",
  "endDate",
  "nextDueDate",
  "lastGeneratedDate",
  "autoDeduct",
  "remindDaysBefore",
  "isActive",
  "note",
];
const TEMPLATE_FIELDS = [
  "name",
  "defaultAmount",
  "type",
  "icon",
  "color",
  "defaultNote",
  "isPinned",
  "sortOrder",
  "usageCount",
];

const MAX_RESTORE_ROWS = 50_000;

/**
 * Khoi phuc backup JSON vao tai khoan hien tai.
 *   - Bo qua ban ghi da xoa mem (deletedAt) -> so du vi khop voi giao dich duoc khoi phuc
 *   - Moi file backup chi khoi phuc 1 lan (dau van tay luu trong activity log)
 */
export const restoreUserBackupJson = async (userId, backup, { fingerprint, ipAddress } = {}) => {
  if (!backup || backup.app !== "money-manager" || !backup.data) {
    throw badRequest("File backup không hợp lệ");
  }

  const data = backup.data;
  // Chi khoi phuc ban ghi con song (bo ban ghi da xoa mem va du lieu khong phai object)
  const alive = (rows) => (Array.isArray(rows) ? rows.filter((r) => r && typeof r === "object" && !r.deletedAt) : []);
  const sourceWallets = alive(data.wallets);
  const sourceCategories = alive(data.categories);
  const sourceTransactions = alive(data.transactions);
  const sourceBudgets = alive(data.budgets);
  const sourceGoals = alive(data.goals);
  const sourceDebts = alive(data.debts);
  const sourceFixedExpenses = alive(data.fixedExpenses);
  const sourceTemplates = alive(data.templates);
  const totalRows = [sourceWallets, sourceCategories, sourceTransactions, sourceBudgets, sourceGoals, sourceDebts, sourceFixedExpenses, sourceTemplates]
    .reduce((s, a) => s + a.length, 0);
  if (totalRows > MAX_RESTORE_ROWS) throw badRequest(`Backup quá lớn (tối đa ${MAX_RESTORE_ROWS} bản ghi)`);

  return withTransaction(async (dbTx) => {
    // khoa user -> 2 lan khoi phuc dong thoi duoc xu ly tuan tu
    await User.findByPk(userId, { transaction: dbTx, lock: dbTx.LOCK.UPDATE });
    if (fingerprint) {
      const already = await ActivityLog.count({
        where: {
          userId,
          action: "restore_backup",
          [Op.and]: [jsonFieldEquals("payload", "fingerprint", fingerprint)],
        },
        transaction: dbTx,
      });
      if (already) throw conflictError("File backup này đã được khôi phục trước đó");
    }

    const walletIdMap = new Map();
    const categoryIdMap = new Map();

    for (const wallet of sourceWallets) {
      const created = await Wallet.create(
        pickFields(wallet, WALLET_FIELDS, { userId }),
        { transaction: dbTx }
      );
      walletIdMap.set(Number(wallet.id), created.id);
    }

    const pendingCategoryParents = [];
    for (const category of sourceCategories) {
      const created = await Category.create(
        pickFields(category, CATEGORY_FIELDS, { userId, parentId: null }),
        { transaction: dbTx }
      );
      categoryIdMap.set(Number(category.id), created.id);
      if (category.parentId) {
        pendingCategoryParents.push({ created, oldParentId: Number(category.parentId) });
      }
    }
    for (const item of pendingCategoryParents) {
      const mappedParentId = categoryIdMap.get(item.oldParentId);
      if (mappedParentId) {
        await item.created.update({ parentId: mappedParentId }, { transaction: dbTx });
      }
    }

    let transactions = 0;
    for (const tx of sourceTransactions) {
      const walletId = walletIdMap.get(Number(tx.walletId));
      if (!walletId) continue;
      await Transaction.create(
        pickFields(tx, TRANSACTION_FIELDS, {
          userId,
          walletId,
          categoryId: tx.categoryId ? categoryIdMap.get(Number(tx.categoryId)) || null : null,
        }),
        { transaction: dbTx }
      );
      transactions++;
    }

    let budgets = 0;
    for (const budget of sourceBudgets) {
      await Budget.create(
        pickFields(budget, BUDGET_FIELDS, {
          userId,
          categoryId: budget.categoryId ? categoryIdMap.get(Number(budget.categoryId)) || null : null,
        }),
        { transaction: dbTx }
      );
      budgets++;
    }

    let goals = 0;
    for (const goal of sourceGoals) {
      await FinancialGoal.create(
        pickFields(goal, GOAL_FIELDS, {
          userId,
          walletId: goal.walletId ? walletIdMap.get(Number(goal.walletId)) || null : null,
        }),
        { transaction: dbTx }
      );
      goals++;
    }

    let debts = 0;
    for (const debt of sourceDebts) {
      await Debt.create(
        pickFields(debt, DEBT_FIELDS, {
          userId,
          walletId: debt.walletId ? walletIdMap.get(Number(debt.walletId)) || null : null,
        }),
        { transaction: dbTx }
      );
      debts++;
    }

    let fixedExpenses = 0;
    for (const fixedExpense of sourceFixedExpenses) {
      const walletId = fixedExpense.walletId ? walletIdMap.get(Number(fixedExpense.walletId)) || null : null;
      if (!walletId) continue;
      await FixedExpense.create(
        pickFields(fixedExpense, FIXED_EXPENSE_FIELDS, {
          userId,
          walletId,
          categoryId: fixedExpense.categoryId
            ? categoryIdMap.get(Number(fixedExpense.categoryId)) || null
            : null,
        }),
        { transaction: dbTx }
      );
      fixedExpenses++;
    }

    let templates = 0;
    for (const template of sourceTemplates) {
      await ExpenseTemplate.create(
        pickFields(template, TEMPLATE_FIELDS, {
          userId,
          walletId: template.walletId ? walletIdMap.get(Number(template.walletId)) || null : null,
          categoryId: template.categoryId ? categoryIdMap.get(Number(template.categoryId)) || null : null,
        }),
        { transaction: dbTx }
      );
      templates++;
    }

    const summary = {
      wallets: walletIdMap.size,
      categories: categoryIdMap.size,
      transactions,
      budgets,
      goals,
      debts,
      fixedExpenses,
      templates,
    };
    await ActivityLog.create(
      { userId, action: "restore_backup", entityType: "user", entityId: userId, payload: { fingerprint, summary }, ipAddress },
      { transaction: dbTx }
    );
    return summary;
  });
};
