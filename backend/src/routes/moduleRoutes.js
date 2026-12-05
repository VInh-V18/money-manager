/**
 * Route cua cac module nho, gop 1 file: /api/budgets, /api/fixed-expenses, /api/goals, /api/debts,
 * /api/templates, /api/notifications. Moi router deu can dang nhap.
 */

// Gop nhieu route module nho thanh 1 file de tien quan ly
import express from "express";
import * as vietQr from "../controllers/vietQrController.js";
import { debtQrQuerySchema } from "../validations/vietQrValidation.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { validate } from "../middlewares/validateMiddleware.js";

import * as budget from "../controllers/budgetController.js";
import * as fixed from "../controllers/fixedExpenseController.js";
import * as goal from "../controllers/goalController.js";
import * as debt from "../controllers/debtController.js";
import * as tpl from "../controllers/templateController.js";
import * as notif from "../controllers/notificationController.js";

import {
  createBudgetSchema,
  updateBudgetSchema,
} from "../validations/budgetValidation.js";
import {
  createFixedExpenseSchema,
  dismissSuggestionSchema,
  acceptSuggestionSchema,
  updateFixedExpenseSchema,
} from "../validations/fixedExpenseValidation.js";
import {
  createGoalSchema,
  updateGoalSchema,
  addToGoalSchema,
  withdrawFromGoalSchema,
  createDebtSchema,
  updateDebtSchema,
  payDebtSchema,
  createTemplateSchema,
  updateTemplateSchema,
  useTemplateSchema,
} from "../validations/otherValidations.js";
import { updateNotificationPreferenceSchema } from "../validations/notificationValidation.js";

// ===== Budget =====
export const budgetRouter = express.Router();
budgetRouter.use(protectedRoute);
// Danh sach ngan sach
budgetRouter.get("/", budget.listBudgets);
// Tinh hinh dung ngan sach ky hien tai
budgetRouter.get("/summary", budget.getBudgetSummary);
// Goi y ngan sach tu lich su chi
budgetRouter.get("/suggestions", budget.suggestBudgets);
// Tao ngan sach
budgetRouter.post("/", validate(createBudgetSchema), budget.createBudget);
// Chi tiet ngan sach
budgetRouter.get("/:id", budget.getBudget);
// Sua ngan sach
budgetRouter.put("/:id", validate(updateBudgetSchema), budget.updateBudget);
// Xoa ngan sach
budgetRouter.delete("/:id", budget.deleteBudget);

// ===== FixedExpense =====
export const fixedRouter = express.Router();
fixedRouter.use(protectedRoute);
// Danh sach khoan chi co dinh
fixedRouter.get("/", fixed.listFixedExpenses);
// Sinh ngay cac khoan den han
fixedRouter.post("/generate-due", fixed.generateDue); // chay tay
// Khoan lap lai phat hien tu lich su
fixedRouter.get("/suggestions", fixed.listSuggestions);
// Bo qua goi y khoan lap lai
fixedRouter.post("/suggestions/dismiss", validate(dismissSuggestionSchema), fixed.dismissRecurringSuggestion);
// Theo doi khoan lap lai duoc goi y
fixedRouter.post("/suggestions/accept", validate(acceptSuggestionSchema), fixed.acceptSuggestion);
// Tao khoan chi co dinh
fixedRouter.post("/", validate(createFixedExpenseSchema), fixed.createFixedExpense);
// Chi tiet khoan chi co dinh
fixedRouter.get("/:id", fixed.getFixedExpense);
// Sua khoan chi co dinh
fixedRouter.put("/:id", validate(updateFixedExpenseSchema), fixed.updateFixedExpense);
// Xoa khoan chi co dinh
fixedRouter.delete("/:id", fixed.deleteFixedExpense);

// ===== Goal =====
export const goalRouter = express.Router();
goalRouter.use(protectedRoute);
// Danh sach muc tieu
goalRouter.get("/", goal.listGoals);
// Tao muc tieu
goalRouter.post("/", validate(createGoalSchema), goal.createGoal);
// Chi tiet muc tieu
goalRouter.get("/:id", goal.getGoal);
// Sua muc tieu
goalRouter.put("/:id", validate(updateGoalSchema), goal.updateGoal);
// Xoa muc tieu
goalRouter.delete("/:id", goal.deleteGoal);
// Nap tien vao muc tieu
goalRouter.post("/:id/add", validate(addToGoalSchema), goal.addToGoal);
// Rut tien khoi muc tieu
goalRouter.post("/:id/withdraw", validate(withdrawFromGoalSchema), goal.withdrawFromGoal);

// ===== Debt =====
export const debtRouter = express.Router();
debtRouter.use(protectedRoute);
// Danh sach khoan no
debtRouter.get("/", debt.listDebts);
// Tao khoan no
debtRouter.post("/", validate(createDebtSchema), debt.createDebt);
// Chi tiet khoan no
debtRouter.get("/:id", debt.getDebt);
// Sua khoan no
debtRouter.put("/:id", validate(updateDebtSchema), debt.updateDebt);
// Xoa khoan no
debtRouter.delete("/:id", debt.deleteDebt);
// Tra / thu no
debtRouter.post("/:id/pay", validate(payDebtSchema), debt.payDebt);
// Ma VietQR de nguoi no chuyen tra phan con lai (kem ma doi soat tu gach no)
debtRouter.get("/:id/qr", validate(debtQrQuerySchema, "query"), vietQr.debtQr);

// ===== Template =====
export const templateRouter = express.Router();
templateRouter.use(protectedRoute);
// Danh sach mau giao dich
templateRouter.get("/", tpl.listTemplates);
// Tao mau giao dich
templateRouter.post("/", validate(createTemplateSchema), tpl.createTemplate);
// Chi tiet mau
templateRouter.get("/:id", tpl.getTemplate);
// Sua mau
templateRouter.put("/:id", validate(updateTemplateSchema), tpl.updateTemplate);
// Xoa mau
templateRouter.delete("/:id", tpl.deleteTemplate);
// Tao giao dich tu mau
templateRouter.post("/:id/use", validate(useTemplateSchema), tpl.useTemplate);

// ===== Notification =====
export const notifRouter = express.Router();
notifRouter.use(protectedRoute);
// Danh sach thong bao
notifRouter.get("/", notif.listNotifications);
// Cai dat thong bao
notifRouter.get("/preferences", notif.getPreferences);
// Cap nhat cai dat thong bao (ke ca email bao cao)
notifRouter.put("/preferences", validate(updateNotificationPreferenceSchema), notif.updatePreferences);
// So thong bao chua doc
notifRouter.get("/unread-count", notif.getUnreadCount);
// Danh dau tat ca da doc
notifRouter.put("/mark-all-read", notif.markAllRead);
// Danh dau da doc
notifRouter.put("/:id/read", notif.markRead);
// Xoa moi thong bao da doc
notifRouter.delete("/read-all", notif.deleteAllRead);
// Xoa thong bao
notifRouter.delete("/:id", notif.deleteNotification);
