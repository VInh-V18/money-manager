import { Op, fn, col } from "sequelize";
import {
  ActivityLog,
  Feedback,
  JobRun,
  LoginHistory,
  Transaction,
  User,
  Wallet,
} from "../models/index.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ok } from "../utils/response.js";
import { notFoundError, forbiddenError, badRequest } from "../utils/errors.js";
import { withTransaction } from "../utils/dbTransaction.js";
import { writeActivityLog } from "../services/activityLogService.js";
import { escapeLike } from "../utils/sanitize.js";
import { checkReadiness } from "../services/healthService.js";
import { getJobsHealth } from "../jobs/jobRunner.js";
import { getQueueStats } from "../jobs/queue.js";
import { JOBS, runJobNow } from "../jobs/cronJobs.js";

const paginate = (query) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  return { page, limit, offset: (page - 1) * limit };
};

export const dashboard = asyncHandler(async (req, res) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [
    totalUsers,
    newUsersToday,
    totalTransactions,
    totalWallets,
    openFeedback,
    failedLoginsToday,
  ] = await Promise.all([
    User.count(),
    User.count({ where: { createdAt: { [Op.gte]: today } } }),
    Transaction.count({ paranoid: false }),
    Wallet.count({ paranoid: false }),
    Feedback.count({ where: { status: "open" } }),
    LoginHistory.count({
      where: {
        status: { [Op.ne]: "SUCCESS" },
        createdAt: { [Op.gte]: today },
      },
    }),
  ]);

  return ok(res, {
    totalUsers,
    newUsersToday,
    totalTransactions,
    totalWallets,
    openFeedback,
    failedLoginsToday,
  });
});

export const listUsers = asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const where = {};
  if (req.query.q) {
    const safeQ = escapeLike(req.query.q);
    where[Op.or] = [
      { email: { [Op.like]: `%${safeQ}%` } },
      { username: { [Op.like]: `%${safeQ}%` } },
      { displayName: { [Op.like]: `%${safeQ}%` } },
    ];
  }
  if (req.query.role) where.role = req.query.role;

  const { rows, count } = await User.findAndCountAll({
    where,
    attributes: { exclude: ["hashedPassword", "twoFactorSecret", "twoFactorLastStep"] },
    order: [["createdAt", "DESC"]],
    limit,
    offset,
  });

  return ok(res, {
    items: rows,
    pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) },
  });
});

// Vai tro ADMIN duoc phep gan / duoc phep sua (chi nhung vai tro duoi ADMIN)
const ADMIN_MANAGEABLE_ROLES = new Set(["USER", "PREMIUM_USER", "SUPPORT", "AUDITOR"]);

/**
 * Doi vai tro theo phan cap:
 *   - Khong ai tu doi vai tro cua chinh minh
 *   - ADMIN chi sua nguoi co vai tro duoi ADMIN va chi gan vai tro duoi ADMIN
 *   - SUPER_ADMIN sua duoc tat ca, nhung khong ha cap SUPER_ADMIN cuoi cung
 *   - Moi thay doi duoc ghi activity log
 */
export const updateUserRole = asyncHandler(async (req, res) => {
  const actor = req.user;
  const newRole = req.body.role;
  const targetId = Number(req.params.id);
  if (targetId === actor.id) throw forbiddenError("Không thể tự thay đổi vai trò của chính mình");

  const user = await withTransaction(async (dbTx) => {
    const target = await User.findByPk(targetId, { transaction: dbTx, lock: dbTx.LOCK.UPDATE });
    if (!target) throw notFoundError("Không tìm thấy user");
    const oldRole = target.role;
    if (oldRole === newRole) return target;

    if (actor.role !== "SUPER_ADMIN") {
      if (!ADMIN_MANAGEABLE_ROLES.has(oldRole)) {
        throw forbiddenError("Chỉ SUPER_ADMIN được thay đổi vai trò của quản trị viên");
      }
      if (!ADMIN_MANAGEABLE_ROLES.has(newRole)) {
        throw forbiddenError("Chỉ SUPER_ADMIN được cấp quyền ADMIN hoặc SUPER_ADMIN");
      }
    }
    if (oldRole === "SUPER_ADMIN") {
      const superAdmins = await User.count({ where: { role: "SUPER_ADMIN" }, transaction: dbTx });
      if (superAdmins <= 1) throw badRequest("Không thể hạ cấp SUPER_ADMIN cuối cùng");
    }

    await target.update({ role: newRole }, { transaction: dbTx });
    await writeActivityLog({
      userId: actor.id,
      action: "admin_change_role",
      entityType: "user",
      entityId: target.id,
      payload: { from: oldRole, to: newRole, targetEmail: target.email },
      ipAddress: req.ip,
      transaction: dbTx,
    });
    return target;
  });

  return ok(res, { user }, "Đã cập nhật role");
});

export const listFeedback = asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const where = {};
  if (req.query.status) where.status = req.query.status;
  if (req.query.type) where.type = req.query.type;

  const { rows, count } = await Feedback.findAndCountAll({
    where,
    include: [{ model: User, attributes: ["id", "email", "displayName"] }],
    order: [["createdAt", "DESC"]],
    limit,
    offset,
  });
  return ok(res, {
    items: rows,
    pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) },
  });
});

export const updateFeedbackStatus = asyncHandler(async (req, res) => {
  const feedback = await Feedback.findByPk(req.params.id);
  if (!feedback) throw notFoundError("Không tìm thấy feedback");
  await feedback.update({ status: req.body.status });
  return ok(res, { feedback }, "Đã cập nhật feedback");
});

export const listSystemLogs = asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const { rows, count } = await ActivityLog.findAndCountAll({
    include: [{ model: User, attributes: ["id", "email", "displayName"] }],
    order: [["createdAt", "DESC"]],
    limit,
    offset,
  });
  return ok(res, {
    items: rows,
    pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) },
  });
});

export const userGrowth = asyncHandler(async (req, res) => {
  const rows = await User.findAll({
    attributes: [[fn("DATE", col("createdAt")), "date"], [fn("COUNT", col("id")), "count"]],
    group: [fn("DATE", col("createdAt"))],
    order: [[fn("DATE", col("createdAt")), "DESC"]],
    limit: 30,
    raw: true,
  });
  return ok(res, { items: rows.reverse() });
});


// ===== He thong: suc khoe + job nen =====
export const systemHealth = asyncHandler(async (req, res) => {
  const report = await checkReadiness({ jobs: JOBS });
  return ok(res, report);
});

export const systemJobs = asyncHandler(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const where = req.query.job ? { jobName: String(req.query.job) } : {};
  const [jobs, recent, queue] = await Promise.all([
    getJobsHealth(JOBS),
    JobRun.findAll({ where, order: [["startedAt", "DESC"]], limit }),
    getQueueStats(),
  ]);
  return ok(res, { jobs, recent, queue });
});

export const runSystemJob = asyncHandler(async (req, res) => {
  const result = await runJobNow(req.params.name, "manual");
  if (!result) throw notFoundError("Không có job này");
  await writeActivityLog({
    userId: req.user.id,
    action: "RUN_JOB",
    entityType: "job",
    entityId: null,
    payload: { job: req.params.name, status: result.status, runId: result.runId },
    ipAddress: req.ip,
  });
  return ok(res, result, result.ran ? `Đã chạy job ${req.params.name}` : "Job đang chạy ở instance khác");
});
