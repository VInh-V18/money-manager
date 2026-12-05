/** Job canh bao som khi so du du bao sap am */
import { Op } from "sequelize";
import { createNotification } from "../../services/notificationService.js";
import { Transaction } from "../../models/index.js";
import { addDays, formatDate, today } from "../../utils/date.js";
import { logger } from "../../utils/logger.js";
import { forecastCashflow } from "../../services/cashflowForecastService.js";
import { formatMoney } from "../../utils/money.js";
import { hasNotificationSince, mapLimit, USER_CONCURRENCY } from "./shared.js";

/**
 * Job 10: Canh bao dong tien - 07:40 moi ngay: du bao 14 ngay, bao truoc neu tong so du
 * sap am hoac vi khong du tien cho khoan tu tru. Moi nguoi toi da 1 canh bao / 7 ngay.
 */
export const cashflowAlertJob = async () => {
  const since30 = formatDate(addDays(today(), -30));
  const users = await Transaction.findAll({
    where: { transactionDate: { [Op.gte]: since30 } },
    attributes: ["userId"],
    group: ["userId"],
    raw: true,
  });
  let alerted = 0;
  let failures = 0;
  await mapLimit(users, USER_CONCURRENCY, async ({ userId }) => {
    try {
      if (await hasNotificationSince(userId, "low_balance", "cashflow", 0, addDays(today(), -7))) return;
      const f = await forecastCashflow(userId, { days: 14 });
      const warning = f.walletWarnings[0];
      if (!f.goesNegativeOn && !warning) return;
      const message = f.goesNegativeOn
        ? `Theo dự báo, tổng số dư có thể xuống dưới 0 vào ngày ${f.goesNegativeOn} (thấp nhất ${formatMoney(f.lowest.balance, f.baseCurrency)}). Xem Báo cáo → Dự báo dòng tiền.`
        : `Ví "${warning.walletName}" có thể thiếu ${formatMoney(warning.shortfall, warning.currency)} cho khoản "${warning.label}" ngày ${warning.date}.`;
      await createNotification(userId, {
        type: "low_balance",
        severity: "warning",
        title: "Cảnh báo dòng tiền 2 tuần tới",
        message,
        relatedEntity: { entityType: "cashflow", entityId: 0 },
      });
      alerted++;
    } catch (err) {
      failures++;
      logger.error(`[JOB] Lỗi dự báo dòng tiền userId=${userId}: ${err.message}`, { stack: err.stack });
    }
  });
  return { users: users.length, alerted, failures };
};
