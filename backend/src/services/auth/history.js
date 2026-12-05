/** Lich su dang nhap / nhat ky hoat dong + nhan dien thiet bi tu User-Agent */
import { ActivityLog, LoginHistory } from "../../models/index.js";

/**
 * Doan trinh duyet / he dieu hanh / loai thiet bi tu chuoi User-Agent (hien o danh sach thiet bi va lich su dang nhap).
 * Thu tu kiem tra quan trong: Edge cung chua "Chrome/", Chrome cung chua "Safari/".
 */
export const getClientInfo = (userAgent = "") => {
  const ua = String(userAgent || "");
  const browser =
    ua.includes("Edg/")
      ? "Microsoft Edge"
      : ua.includes("Chrome/")
        ? "Chrome"
        : ua.includes("Firefox/")
          ? "Firefox"
          : ua.includes("Safari/")
            ? "Safari"
            : "Unknown";
  const os =
    ua.includes("Windows")
      ? "Windows"
      : ua.includes("Android")
        ? "Android"
        : ua.includes("iPhone") || ua.includes("iPad")
          ? "iOS"
          : ua.includes("Mac OS")
            ? "macOS"
            : ua.includes("Linux")
              ? "Linux"
              : "Unknown";
  const deviceName = ua.includes("Mobile") || ua.includes("Android") || ua.includes("iPhone")
    ? "Mobile"
    : "Desktop";
  return { browser, os, deviceName };
};

/**
 * @param {{ userId?: number | null, email?: string | null, status: string, reason?: string | null,
 *   userAgent?: string, ipAddress?: string }} entry
 */
export const recordLoginHistory = async ({
  userId,
  email,
  status,
  reason,
  userAgent,
  ipAddress,
}) => {
  const clientInfo = getClientInfo(userAgent);
  await LoginHistory.create({
    userId,
    email,
    status,
    reason,
    userAgent: userAgent?.slice(0, 500),
    ipAddress,
    ...clientInfo,
  }).catch(() => {});
};

/** Lich su dang nhap cua toi (moi nhat truoc, loc theo trang thai, phan trang) */
export const listLoginHistoryService = async (userId, { page = 1, limit = 20, status } = {}) => {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const where = { userId };
  if (status) where.status = status;
  const { rows, count } = await LoginHistory.findAndCountAll({
    where,
    order: [["createdAt", "DESC"]],
    limit: safeLimit,
    offset: (safePage - 1) * safeLimit,
  });
  return {
    items: rows,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: count,
      totalPages: Math.ceil(count / safeLimit),
    },
  };
};

/** Nhat ky hoat dong cua toi (moi nhat truoc, phan trang) */
export const listActivityLogsService = async (userId, { page = 1, limit = 20 } = {}) => {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const { rows, count } = await ActivityLog.findAndCountAll({
    where: { userId },
    order: [["createdAt", "DESC"]],
    limit: safeLimit,
    offset: (safePage - 1) * safeLimit,
  });
  return {
    items: rows,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: count,
      totalPages: Math.ceil(count / safeLimit),
    },
  };
};
