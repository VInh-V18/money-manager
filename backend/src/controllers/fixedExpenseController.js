import { asyncHandler } from "../utils/asyncHandler.js";
import { ok, created } from "../utils/response.js";
import { notFoundError, forbiddenError, badRequest } from "../utils/errors.js";
import { assertOwnedRefs } from "../services/ownershipService.js";
import { FixedExpense, Category, Wallet } from "../models/index.js";
import { generateDueFixedExpenses, firstDueOnOrAfter } from "../services/fixedExpenseService.js";
import { formatDate, today, addDays, parseDateOnly } from "../utils/date.js";

export const listFixedExpenses = asyncHandler(async (req, res) => {
  const items = await FixedExpense.findAll({
    where: { userId: req.user.id },
    order: [["nextDueDate", "ASC"]],
    include: [
      { model: Wallet, attributes: ["id", "name", "icon", "color"] },
      { model: Category, attributes: ["id", "name", "icon", "color"] },
    ],
  });
  return ok(res, { items });
});

export const getFixedExpense = asyncHandler(async (req, res) => {
  const fe = await FixedExpense.findByPk(req.params.id, {
    include: [{ model: Wallet }, { model: Category }],
  });
  if (!fe) throw notFoundError("Không tìm thấy khoản chi cố định");
  if (fe.userId !== req.user.id) throw forbiddenError();
  return ok(res, { fixedExpense: fe });
});

const assertSchedule = ({ frequency, customIntervalDays, startDate, endDate }) => {
  if (frequency === "custom" && !customIntervalDays) {
    throw badRequest("Chu kỳ tùy chỉnh cần số ngày lặp lại");
  }
  if (endDate && endDate < startDate) throw badRequest("Ngày kết thúc phải sau ngày bắt đầu");
};

export const createFixedExpense = asyncHandler(async (req, res) => {
  await assertOwnedRefs(req.user.id, {
    walletId: req.body.walletId,
    categoryId: req.body.categoryId,
    categoryType: "expense",
  });
  assertSchedule(req.body);
  // Ky dau tien: tu hom nay tro di (khong tru bu cac ky truoc ngay tao)
  const data = {
    ...req.body,
    userId: req.user.id,
    nextDueDate: firstDueOnOrAfter(req.body, formatDate(today())),
  };
  const fe = await FixedExpense.create(data);
  return created(res, { fixedExpense: fe }, "Tạo thành công");
});

export const updateFixedExpense = asyncHandler(async (req, res) => {
  const fe = await FixedExpense.findByPk(req.params.id);
  if (!fe) throw notFoundError("Không tìm thấy khoản chi cố định");
  if (fe.userId !== req.user.id) throw forbiddenError();

  await assertOwnedRefs(req.user.id, {
    walletId: req.body.walletId,
    categoryId: req.body.categoryId,
    categoryType: "expense",
  });
  const data = { ...req.body };
  const schedule = {
    startDate: req.body.startDate ?? fe.startDate,
    frequency: req.body.frequency ?? fe.frequency,
    customIntervalDays: req.body.customIntervalDays !== undefined ? req.body.customIntervalDays : fe.customIntervalDays,
    endDate: req.body.endDate !== undefined ? req.body.endDate : fe.endDate,
  };
  assertSchedule(schedule);
  const scheduleChanged =
    schedule.startDate !== fe.startDate ||
    schedule.frequency !== fe.frequency ||
    Number(schedule.customIntervalDays || 0) !== Number(fe.customIntervalDays || 0);
  if (scheduleChanged) {
    // ky moi: >= hom nay va sau ky da tru gan nhat -> khong tru trung / tru bu qua khu
    const todayStr = formatDate(today());
    const afterLast = fe.lastGeneratedDate ? formatDate(addDays(parseDateOnly(fe.lastGeneratedDate), 1)) : todayStr;
    data.nextDueDate = firstDueOnOrAfter(schedule, afterLast > todayStr ? afterLast : todayStr);
  }

  await fe.update(data);
  return ok(res, { fixedExpense: fe }, "Cập nhật thành công");
});

export const deleteFixedExpense = asyncHandler(async (req, res) => {
  const fe = await FixedExpense.findByPk(req.params.id);
  if (!fe) throw notFoundError();
  if (fe.userId !== req.user.id) throw forbiddenError();
  await fe.destroy();
  return ok(res, null, "Đã xóa");
});

/**
 * Endpoint chay tay - de test cron logic ngay
 */
export const generateDue = asyncHandler(async (req, res) => {
  const result = await generateDueFixedExpenses(req.user.id);
  return ok(
    res,
    result,
    `Đã xử lý: ${result.generated} GD tạo mới, ${result.warned} cảnh báo`
  );
});
