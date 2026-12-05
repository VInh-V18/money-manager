/**
 * Chi phi co dinh lap lai: tim khoan den han (nextDueDate <= hom nay), tao giao dich tu dong (autoDeduct)
 * hoac chi nhac, nhac truoc remindDaysBefore ngay, roi dua nextDueDate sang ky sau. Job nen goi hang ngay.
 */

import { Op } from "sequelize";
import { FixedExpense, Notification, Wallet } from "../models/index.js";
import { jsonFieldEquals } from "../utils/sqlJson.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { toCents, formatMoney } from "../utils/money.js";
import { logger } from "../utils/logger.js";
import {
  formatDate,
  today,
  computeNextDueDate,
  addDays,
  daysBetween,
} from "../utils/date.js";
import { createTransactionWithBalance } from "./transactionService.js";
import { createNotification } from "./notificationService.js";

/**
 * Quet tat ca chi co dinh den han -> tao giao dich tuong ung.
 *
 * Logic:
 *   - Lay tat ca FE active co nextDueDate <= hom nay
 *   - Voi moi FE:
 *       + Neu autoDeduct = true: tao GD expense, tru vi
 *           - Neu vi khong du tien: KHONG tao GD, tao notif canh bao
 *       + Neu autoDeduct = false: chi tao notification "den han"
 *       + Cap nhat nextDueDate cho lan sau
 *   - Quet luon FE co nextDueDate trong vong remindDaysBefore -> nhac truoc
 *
 * Han la chuoi YYYY-MM-DD (DATEONLY) -> so sanh chuoi an toan
 */
const dayOfMonth = (dateOnly) =>
  typeof dateOnly === "string" ? Number(dateOnly.slice(8, 10)) : new Date(dateOnly).getDate();

/**
 * Ky den han dau tien >= notBefore, tinh theo lich tu startDate (giu ngay neo).
 * Dung khi tao / doi lich chi co dinh -> KHONG bao gio quay lai cac ky da qua
 * (truoc day dat nextDueDate = startDate khien cron tru bu tung ky trong qua khu).
 */
export const firstDueOnOrAfter = ({ startDate, frequency, customIntervalDays }, notBefore) => {
  if (startDate >= notBefore) return startDate;
  const anchor = dayOfMonth(startDate);
  let due = startDate;
  for (let i = 0; i < 20000 && due < notBefore; i += 1) {
    due = formatDate(computeNextDueDate(due, frequency, customIntervalDays, anchor));
  }
  return due;
};

/** Xu ly moi khoan den han (cua 1 nguoi neu truyen userId, khong thi tat ca). Tra so giao dich da tao / canh bao. */
export const generateDueFixedExpenses = async (userId = null) => {
  const todayStr = formatDate(today());
  const where = {
    isActive: true,
    nextDueDate: { [Op.lte]: todayStr },
  };
  if (userId) where.userId = userId;

  const items = await FixedExpense.findAll({ where });
  let generated = 0;
  let warned = 0;
  let reminded = 0;
  let failed = 0;

  for (const item of items) {
    try {
      const outcome = await withTransaction(async (dbTx) => {
        // Khoa dong FE + doc lai: neu 2 tien trinh cung quet (nhieu instance,
        // hoac user bam "tao ngay" luc cron chay) thi tien trinh sau thay
        // nextDueDate da duoc day sang ky moi -> bo qua, khong tru tien 2 lan.
        const fe = await FixedExpense.findByPk(item.id, {
          transaction: dbTx,
          lock: dbTx.LOCK.UPDATE,
        });
        if (!fe || !fe.isActive || fe.nextDueDate > todayStr) return "skipped";

        if (fe.endDate && fe.endDate < todayStr) {
          await fe.update({ isActive: false }, { transaction: dbTx });
          return "skipped";
        }

        const dueDate = fe.nextDueDate;
        const nextDueDate = formatDate(
          computeNextDueDate(
            fe.nextDueDate,
            fe.frequency,
            fe.customIntervalDays,
            dayOfMonth(fe.startDate)
          )
        );

        // chi xet vi cua chinh chu khoan chi (du lieu cu co the tro sai vi)
        const wallet = await Wallet.findOne({ where: { id: fe.walletId, userId: fe.userId }, transaction: dbTx });

        if (!fe.autoDeduct) {
          await fe.update({ nextDueDate }, { transaction: dbTx });
          await createNotification(
            fe.userId,
            {
              type: "fixed_expense_due",
              severity: "warning",
              title: "Khoản chi cố định đến hạn",
              message: `"${fe.name}" (${formatMoney(fe.amount, wallet?.currency)}) chờ bạn xác nhận`,
              relatedEntity: { entityType: "fixed_expense", entityId: fe.id },
            },
            dbTx
          );
          return "warned";
        }

        if (!wallet || !wallet.isActive) {
          // vi da xoa / tat -> khong tru tien, nhac user doi vi (van day ky de khong spam)
          await fe.update({ nextDueDate }, { transaction: dbTx });
          await createNotification(
            fe.userId,
            {
              type: "fixed_expense_due",
              severity: "warning",
              title: "Khoản chi cố định chưa được trừ",
              message: `Ví của khoản "${fe.name}" đã bị xóa hoặc tắt hoạt động. Hãy chọn ví khác cho khoản chi này.`,
              relatedEntity: { entityType: "fixed_expense", entityId: fe.id },
            },
            dbTx
          );
          return "warned";
        }
        if (toCents(wallet.balance) < toCents(fe.amount)) {
          // van day nextDueDate de tranh lap canh bao moi ngay
          await fe.update({ nextDueDate }, { transaction: dbTx });
          await createNotification(
            fe.userId,
            {
              type: "low_balance",
              severity: "danger",
              title: "Ví không đủ tiền cho khoản chi cố định",
              message: `Khoản "${fe.name}" (${formatMoney(fe.amount, wallet.currency)}) đến hạn nhưng ví "${
                wallet.name
              }" không đủ tiền`,
              relatedEntity: { entityType: "fixed_expense", entityId: fe.id },
            },
            dbTx
          );
          return "warned";
        }

        // createTransactionWithBalance khoa vi va kiem tra so du lan nua
        await createTransactionWithBalance(
          fe.userId,
          {
            walletId: fe.walletId,
            categoryId: fe.categoryId,
            type: "expense",
            subType: "fixed",
            amount: fe.amount,
            description: fe.name,
            note: `Từ khoản chi cố định #${fe.id}`,
            transactionDate: dueDate,
            fixedExpenseId: fe.id,
          },
          dbTx
        );
        await fe.update({ lastGeneratedDate: dueDate, nextDueDate }, { transaction: dbTx });
        await createNotification(
          fe.userId,
          {
            type: "fixed_expense_generated",
            severity: "info",
            title: "Đã tạo giao dịch từ chi cố định",
            message: `"${fe.name}" đã tự động trừ ${formatMoney(fe.amount, wallet.currency)} từ ví "${wallet.name}"`,
            relatedEntity: { entityType: "fixed_expense", entityId: fe.id },
          },
          dbTx
        );
        return "generated";
      });

      if (outcome === "generated") generated++;
      else if (outcome === "warned") warned++;
    } catch (err) {
      failed++;
      logger.error(`[FixedExpense ${item.id}] generate fail: ${err.message}`, { stack: err.stack });
    }
  }

  // === Quet item sap den han trong remindDaysBefore -> tao reminder
  // (chi cho nhung cai chua duoc reminder gan day)
  const remindCutoff = formatDate(addDays(today(), 7));
  const upcoming = await FixedExpense.findAll({
    where: {
      isActive: true,
      nextDueDate: { [Op.between]: [todayStr, remindCutoff] },
      ...(userId ? { userId } : {}),
    },
  });

  for (const fe of upcoming) {
    const daysUntil = daysBetween(today(), fe.nextDueDate);
    if (daysUntil > 0 && daysUntil <= fe.remindDaysBefore) {
      // moi ngay toi da 1 nhac cho moi khoan (cron + nut "tao ngay" co the goi nhieu lan)
      const alreadyToday = await Notification.count({
        where: {
          userId: fe.userId,
          type: "fixed_expense_due",
          createdAt: { [Op.gte]: today() },
          [Op.and]: [jsonFieldEquals("relatedEntity", "entityId", fe.id), jsonFieldEquals("relatedEntity", "entityType", "fixed_expense")],
        },
      });
      if (alreadyToday > 0) continue;
      const wallet = await Wallet.findByPk(fe.walletId, { attributes: ["currency"] });
      await createNotification(fe.userId, {
        type: "fixed_expense_due",
        severity: "info",
        title: "Sắp đến hạn khoản chi cố định",
        message: `"${fe.name}" (${formatMoney(fe.amount, wallet?.currency)}) sẽ đến hạn ${
          daysUntil === 1 ? "vào ngày mai" : `trong ${daysUntil} ngày`
        }${fe.autoDeduct ? " và sẽ được tự động trừ" : ""}`,
        relatedEntity: { entityType: "fixed_expense", entityId: fe.id },
      });
      reminded++;
    }
  }

  return { generated, warned, reminded, failed, scanned: items.length };
};
