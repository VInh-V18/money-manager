/**
 * Phien dang nhap: cap cap access/refresh token, xoay vong refresh token (co khoang an han
 * cho nhieu tab), dang xuat, liet ke va thu hoi phien.
 */
import { activeSessionIds, kickSessions } from "../sessionGuard.js";
import { Op } from "sequelize";
import { RefreshToken, User } from "../../models/index.js";
import { signAccessToken, signRefreshToken, verifyRefreshToken } from "../../utils/jwt.js";
import { notFoundError, unauthorizedError } from "../../utils/errors.js";
import { addDays } from "../../utils/date.js";
import { hashToken } from "../../utils/tokenHash.js";
import { logger } from "../../utils/logger.js";
import { getClientInfo } from "./history.js";

// Sau khi xoay vong refresh token, token lien truoc van dung duoc trong khoang nay
// (nhieu tab cung refresh mot luc) nhung KHONG duoc xoay vong lan nua.
const REFRESH_GRACE_SECONDS = 30;

/** Thong tin nguoi dung tra ve client (bo mat khau) */
const safeUserJson = (user) => {
  const safeUser = user.toJSON();
  delete safeUser.hashedPassword;
  return safeUser;
};

/** Tim phien theo refresh token: ban hash (moi) hoac ban ro (phien tao truoc migration 005) */
const findSessionByToken = (rawToken, extraWhere = {}) =>
  RefreshToken.findOne({
    where: { token: { [Op.in]: [hashToken(rawToken), String(rawToken)] }, ...extraWhere },
  });

/** Refresh token nay co phai cua phien `row` khong (so ca ban hash lan ban ro cu) */
const isTokenOfRow = (row, rawToken) =>
  Boolean(rawToken) && (row.token === hashToken(rawToken) || row.token === String(rawToken));

/**
 * Tao phien dang nhap moi: luu ban hash cua refresh token + thong tin thiet bi, tra access / refresh token.
 * Phien het han sau 7 ngay ke tu luc dang nhap.
 */
export const issueSession = async (user, { userAgent, ipAddress } = {}) => {
  const refreshToken = signRefreshToken({ id: user.id });
  const clientInfo = getClientInfo(userAgent);

  const session = await RefreshToken.create({
    userId: user.id,
    token: hashToken(refreshToken),
    userAgent: userAgent?.slice(0, 500),
    ipAddress,
    ...clientInfo,
    lastActiveAt: new Date(),
    expiresAt: addDays(new Date(), 7),
  });
  // sid: thu hoi phien (dang xuat thiet bi) co hieu luc ngay voi access token dang dung
  const accessToken = signAccessToken({ id: user.id, sid: session.id });

  return { user: safeUserJson(user), accessToken, refreshToken };
};

/**
 * Refresh token co xoay vong:
 *   - Moi lan refresh cap refresh token MOI, luu hash; token cu thanh "previousToken"
 *   - Token cu gui lai trong REFRESH_GRACE_SECONDS (nhieu tab cung luc): chi cap access token
 *   - Token cu gui lai SAU thoi gian an han = dau hieu bi danh cap -> thu hoi ca phien
 * @returns {{ accessToken, refreshToken?: string }} refreshToken chi co khi vua xoay vong
 */
export const refreshTokenService = async (rawToken) => {
  let payload;
  try {
    payload = verifyRefreshToken(rawToken);
  } catch {
    throw unauthorizedError("Refresh token không hợp lệ");
  }

  const tokenHash = hashToken(rawToken);
  let row = await findSessionByToken(rawToken);
  let usingPrevious = false;
  if (!row) {
    row = await RefreshToken.findOne({ where: { previousToken: tokenHash } });
    if (!row) throw unauthorizedError("Refresh token không hợp lệ");
    usingPrevious = true;
  }

  if (row.revoked) throw unauthorizedError("Phiên đăng nhập đã kết thúc");
  if (row.expiresAt < new Date()) throw unauthorizedError("Refresh token hết hạn");
  if (payload.id !== row.userId) throw unauthorizedError("Refresh token không khớp");

  const user = await User.findByPk(row.userId);
  if (!user) throw unauthorizedError("User không tồn tại");

  if (usingPrevious) {
    const withinGrace =
      row.rotatedAt && Date.now() - new Date(row.rotatedAt).getTime() <= REFRESH_GRACE_SECONDS * 1000;
    if (!withinGrace) {
      await row.update({ revoked: true, revokedAt: new Date() });
      logger.warn(`[auth] refresh token cũ bị dùng lại, thu hồi phiên #${row.id} của user ${row.userId}`);
      throw unauthorizedError("Phiên đăng nhập đã bị thu hồi vì phát hiện token bị dùng lại");
    }
    await row.update({ lastActiveAt: new Date() });
    return { accessToken: signAccessToken({ id: user.id, sid: row.id }) };
  }

  // xoay vong co dieu kien: neu 2 request cung luc, chi 1 request thang
  const newRefreshToken = signRefreshToken({ id: user.id });
  const [affected] = await RefreshToken.update(
    {
      token: hashToken(newRefreshToken),
      previousToken: tokenHash,
      rotatedAt: new Date(),
      lastActiveAt: new Date(),
    },
    { where: { id: row.id, token: row.token, revoked: false } }
  );
  if (affected !== 1) {
    // request khac vua xoay vong -> token nay la "previous", con trong an han
    return { accessToken: signAccessToken({ id: user.id, sid: row.id }) };
  }
  return { accessToken: signAccessToken({ id: user.id, sid: row.id }), refreshToken: newRefreshToken };
};

/** Dang xuat: thu hoi phien cua refresh token nay (ke ca khi trinh duyet gui token lien truoc) */
export const signOutService = async (refreshToken) => {
  if (!refreshToken) return;
  const hashed = hashToken(refreshToken);
  await RefreshToken.update(
    { revoked: true, revokedAt: new Date() },
    { where: { [Op.or]: [{ token: { [Op.in]: [hashed, String(refreshToken)] } }, { previousToken: hashed }] } }
  );
};

/** Danh sach phien con hieu luc (Cai dat -> Thiet bi), danh dau phien cua thiet bi dang xem */
export const listSessionsService = async (userId, currentRefreshToken) => {
  const rows = await RefreshToken.findAll({
    where: {
      userId,
      revoked: false,
      expiresAt: { [Op.gt]: new Date() },
    },
    order: [["lastActiveAt", "DESC"], ["createdAt", "DESC"]],
  });

  return rows.map((row) => ({
    id: row.id,
    deviceName: row.deviceName,
    browser: row.browser,
    os: row.os,
    ipAddress: row.ipAddress,
    lastActiveAt: row.lastActiveAt,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    isCurrent: isTokenOfRow(row, currentRefreshToken),
  }));
};

/** Dang xuat 1 thiet bi; kickSessions ngat socket cua thiet bi do ngay lap tuc */
export const revokeSessionService = async (userId, sessionId, currentRefreshToken) => {
  const row = await RefreshToken.findOne({
    where: { id: sessionId, userId, revoked: false },
  });
  if (!row) throw notFoundError("Không tìm thấy phiên đăng nhập");
  await row.update({ revoked: true, revokedAt: new Date() });
  await kickSessions(userId, [row.id]);
  return { revokedCurrent: isTokenOfRow(row, currentRefreshToken) };
};

/** Dang xuat moi thiet bi khac, giu lai phien hien tai */
export const revokeOtherSessionsService = async (userId, currentRefreshToken) => {
  const where = { userId, revoked: false };
  if (currentRefreshToken) {
    where.token = { [Op.notIn]: [hashToken(currentRefreshToken), String(currentRefreshToken)] };
  }
  const sids = await activeSessionIds(userId, where.token ? { token: where.token } : {});
  const [count] = await RefreshToken.update(
    { revoked: true, revokedAt: new Date() },
    { where }
  );
  await kickSessions(userId, sids);
  return { revokedCount: count };
};
