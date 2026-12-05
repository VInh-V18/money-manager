/**
 * Xu ly request /api/fixed-expenses: khoan chi co dinh lap lai (CRUD, chay tay ky den han) va goi y
 * khoan lap lai phat hien tu lich su giao dich (services/recurringService.js).
 */

import { asyncHandler } from "../utils/asyncHandler.js";
import { ok, created } from "../utils/response.js";
import { notFoundError, badRequest } from "../utils/errors.js";
import { assertOwnedRefs, findOwnedOrThrow } from "../services/ownershipService.js";
import { FixedExpense, Category, Wallet } from "../models/index.js";
import { generateDueFixedExpenses, firstDueOnOrAfter } from "../services/fixedExpenseService.js";
import { detectRecurring, dismissSuggestion } from "../services/recurringService.js";
import { formatDate, today, addDays, parseDateOnly } from "../utils/date.js";

/** GET /api/fixed-expenses: Danh sach khoan chi co dinh */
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

/** GET /api/fixed-expenses/:id: Chi tiet khoan chi co dinh */
export const getFixedExpense = asyncHandler(async (req, res) => {
  const fe = await findOwnedOrThrow(FixedExpense, req.params.id, req.user.id, { notFound: "Không tìm thấy khoản chi cố định", include: [{ model: Wallet }, { model: Category }] });
  return ok(res, { fixedExpense: fe });
});

/** Lich lap hop le: chu ky tuy chinh can so ngay; ngay ket thuc khong truoc ngay bat dau */
const assertSchedule = ({ frequency, customIntervalDays, startDate, endDate }) => {
  if (frequency === "custom" && !customIntervalDays) {
    throw badRequest("Chu kỳ tùy chỉnh cần số ngày lặp lại");
  }
  if (endDate && endDate < startDate) throw badRequest("Ngày kết thúc phải sau ngày bắt đầu");
};

/** POST /api/fixed-expenses: Tao khoan chi co dinh */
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

/** PUT /api/fixed-expenses/:id: Sua khoan chi co dinh */
export const updateFixedExpense = asyncHandler(async (req, res) => {
  const fe = await findOwnedOrThrow(FixedExpense, req.params.id, req.user.id, { notFound: "Không tìm thấy khoản chi cố định" });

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
  // Doi lich (ngay bat dau / chu ky) thi phai tinh lai ky den han tiep theo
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

/** DELETE /api/fixed-expenses/:id: Xoa khoan chi co dinh */
export const deleteFixedExpense = asyncHandler(async (req, res) => {
  const fe = await findOwnedOrThrow(FixedExpense, req.params.id, req.user.id);
  await fe.destroy();
  return ok(res, null, "Đã xóa");
});

/**
 * POST /api/fixed-expenses/generate-due: Sinh ngay cac khoan den han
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


// ===== Goi y khoan lap lai =====
/** GET /api/fixed-expenses/suggestions: Khoan lap lai phat hien tu lich su */
export const listSuggestions = asyncHandler(async (req, res) => {
  const type = req.query.type === "income" ? "income" : "expense";
  const items = await detectRecurring(req.user.id, { type });
  return ok(res, { items });
});

/** POST /api/fixed-expenses/suggestions/dismiss: Bo qua goi y khoan lap lai */
export const dismissRecurringSuggestion = asyncHandler(async (req, res) => {
  await dismissSuggestion(req.user.id, req.body.key);
  return ok(res, null, "Đã bỏ qua gợi ý");
});

/**
 * POST /api/fixed-expenses/suggestions/accept: Theo doi khoan lap lai duoc goi y
 * Tao khoan chi co dinh tu goi y (co the sua vi/danh muc/tu dong tru)
 */
export const acceptSuggestion = asyncHandler(async (req, res) => {
  // Tinh lai goi y tu du lieu hien tai (khong tin du lieu client gui), tim dung goi y theo key
  const suggestion = (await detectRecurring(req.user.id, { type: "expense" })).find((s) => s.key === req.body.key);
  if (!suggestion) throw notFoundError("Gợi ý không còn hiệu lực");
  const walletId = req.body.walletId ?? suggestion.walletId;
  if (!walletId) throw badRequest("Hãy chọn ví cho khoản chi cố định");
  const categoryId = req.body.categoryId !== undefined ? req.body.categoryId : suggestion.categoryId;
  await assertOwnedRefs(req.user.id, { walletId, categoryId, categoryType: "expense" });
  const schedule = {
    frequency: suggestion.frequency,
    customIntervalDays: suggestion.customIntervalDays,
    startDate: suggestion.nextExpectedDate,
  };
  const fe = await FixedExpense.create({
    userId: req.user.id,
    walletId,
    categoryId: categoryId || null,
    name: (req.body.name || suggestion.name).slice(0, 150),
    amount: req.body.amount ?? suggestion.amount,
    ...schedule,
    autoDeduct: req.body.autoDeduct ?? false,  // mac dinh chi nhac, khong tu tru tien
    remindDaysBefore: req.body.remindDaysBefore ?? 2,
    note: `Tạo từ gợi ý (${suggestion.occurrences} lần ${suggestion.frequencyLabel})`,
    nextDueDate: firstDueOnOrAfter(schedule, formatDate(today())),
  });
  // da co khoan co dinh -> lan sau goi y se tu loai; bo qua them de chac chan
  await dismissSuggestion(req.user.id, suggestion.key);
  return created(res, { fixedExpense: fe }, "Đã tạo khoản chi cố định");
});
