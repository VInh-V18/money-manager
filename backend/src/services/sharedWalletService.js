/**
 * Vi chia se (so chung gia dinh / nhom): moi thanh vien bang email, chap nhan / tu choi, doi quyen, roi vi,
 * kiem tra quyen (owner / editor / viewer) cho moi thao tac tren vi va bao realtime cho moi nguoi dung chung.
 * Giao dich trong vi chia se luon nam trong so cua chu vi.
 */

import { Category, User, Wallet, WalletMember } from "../models/index.js";
import { badRequest, conflictError, forbiddenError, notFoundError } from "../utils/errors.js";
import { createNotification } from "./notificationService.js";
import { emitDataChanged } from "../utils/socket.js";

/**
 * Quyen cua user tren 1 vi: owner (chu) | editor | viewer.
 * Khong phan biet "khong ton tai" va "khong duoc chia se" (404) -> khong lo id vi.
 * @returns {Promise<{ wallet: Wallet, role: "owner"|"editor"|"viewer" }>}
 */
export const getWalletAccess = async (userId, walletId, { transaction } = {}) => {
  const wallet = await Wallet.findByPk(walletId, { transaction });
  if (!wallet) throw notFoundError("Không tìm thấy ví");
  if (wallet.userId === userId) return { wallet, role: "owner" };
  const member = await WalletMember.findOne({ where: { walletId: wallet.id, userId, status: "active" }, transaction });
  if (!member) throw notFoundError("Không tìm thấy ví");
  return { wallet, role: member.role };
};

/** Quyen ghi (owner/editor) - viewer -> 403 */
export const requireWalletEditor = async (userId, walletId, options) => {
  const access = await getWalletAccess(userId, walletId, options);
  if (access.role === "viewer") throw forbiddenError("Bạn chỉ có quyền xem ví này");
  return access;
};

/** userId chu vi + thanh vien dang hoat dong (de day realtime) */
export const walletAudience = async (walletId) => {
  const wallet = await Wallet.findByPk(walletId, { attributes: ["userId"], paranoid: false });
  const members = await WalletMember.findAll({ where: { walletId, status: "active" }, attributes: ["userId"] });
  return [wallet?.userId, ...members.map((m) => m.userId)].filter(Boolean);
};

/** Bao "du lieu doi" toi chu vi va moi thanh vien cua tung vi (frontend tu tai lai phan lien quan) */
export const notifyWalletChanged = async (walletIds, payload) => {
  for (const walletId of [...new Set(walletIds.filter(Boolean))]) {
    emitDataChanged(await walletAudience(walletId), { ...payload, walletIds: [walletId] });
  }
};

/** Vi phai do chinh nguoi nay so huu (chi chu vi moi moi / doi quyen thanh vien) */
const ownWalletOrThrow = async (ownerId, walletId) => {
  const wallet = await Wallet.findOne({ where: { id: walletId, userId: ownerId } });
  if (!wallet) throw notFoundError("Không tìm thấy ví");
  return wallet;
};

/** Thanh vien -> JSON tra ve client (kem ten, email, anh cua nguoi duoc moi) */
const serializeMember = (m) => ({
  id: m.id,
  walletId: m.walletId,
  userId: m.userId,
  role: m.role,
  status: m.status,
  createdAt: m.createdAt,
  respondedAt: m.respondedAt,
  user: m.member ? { id: m.member.id, displayName: m.member.displayName, email: m.member.email, avatarUrl: m.member.avatarUrl } : null,
});

/** Chu vi + danh sach thanh vien (ai co quyen xem vi deu xem duoc) */
export const listMembers = async (userId, walletId) => {
  const { wallet } = await getWalletAccess(userId, walletId);
  const [owner, members] = await Promise.all([
    User.findByPk(wallet.userId, { attributes: ["id", "displayName", "email", "avatarUrl"] }),
    WalletMember.findAll({
      where: { walletId: wallet.id },
      include: [{ model: User, as: "member", attributes: ["id", "displayName", "email", "avatarUrl"] }],
      order: [["createdAt", "ASC"]],
    }),
  ]);
  return {
    owner: owner ? { id: owner.id, displayName: owner.displayName, email: owner.email, avatarUrl: owner.avatarUrl } : null,
    members: members.map(serializeMember),
  };
};

/**
 * Chu vi moi 1 nguoi (da co tai khoan) bang email; nguoi duoc moi nhan thong bao, cho chap nhan.
 * Toi da 20 thanh vien / vi.
 */
export const inviteMember = async (ownerId, walletId, { email, role = "editor" }) => {
  const wallet = await ownWalletOrThrow(ownerId, walletId);
  if (!wallet.isActive) throw badRequest("Ví đã tắt hoạt động, không thể chia sẻ");
  const invitee = await User.findOne({ where: { email: String(email).trim().toLowerCase() } });
  if (!invitee) throw notFoundError("Email này chưa đăng ký Money Manager");
  if (invitee.id === ownerId) throw badRequest("Bạn đã là chủ ví");
  const existing = await WalletMember.findOne({ where: { walletId: wallet.id, userId: invitee.id } });
  if (existing) throw conflictError(existing.status === "pending" ? "Đã mời người này, đang chờ chấp nhận" : "Người này đã là thành viên");
  const count = await WalletMember.count({ where: { walletId: wallet.id } });
  if (count >= 20) throw badRequest("Mỗi ví tối đa 20 thành viên");

  const member = await WalletMember.create({ walletId: wallet.id, userId: invitee.id, role, status: "pending", invitedByUserId: ownerId });
  const owner = await User.findByPk(ownerId, { attributes: ["displayName"] });
  await createNotification(invitee.id, {
    type: "system",
    severity: "info",
    title: "Lời mời dùng chung ví",
    message: `${owner?.displayName || "Một người dùng"} mời bạn ${role === "editor" ? "cùng ghi chép" : "xem"} ví "${wallet.name}". Vào trang Ví tiền để chấp nhận.`,
    relatedEntity: { entityType: "wallet_member", entityId: member.id },
  });
  emitDataChanged(invitee.id, { entity: "member", action: "invite", ids: [member.id] });
  await member.reload({ include: [{ model: User, as: "member", attributes: ["id", "displayName", "email", "avatarUrl"] }] });
  return serializeMember(member);
};

/** Loi moi dang cho nguoi dung nay tra loi (bo loi moi cua vi da bi xoa) */
export const listInvitations = async (userId) => {
  const rows = await WalletMember.findAll({
    where: { userId, status: "pending" },
    include: [
      { model: Wallet, attributes: ["id", "name", "currency", "color", "icon"] },
      { model: User, as: "invitedBy", attributes: ["id", "displayName", "email"] },
    ],
    order: [["createdAt", "DESC"]],
  });
  return rows
    .filter((r) => r.Wallet)
    .map((r) => ({
      id: r.id,
      role: r.role,
      createdAt: r.createdAt,
      wallet: r.Wallet,
      invitedBy: r.invitedBy ? { id: r.invitedBy.id, displayName: r.invitedBy.displayName, email: r.invitedBy.email } : null,
    }));
};

/** Chap nhan (status = active) hoac tu choi (xoa loi moi), bao lai cho chu vi */
export const respondInvitation = async (userId, memberId, accept) => {
  const member = await WalletMember.findOne({ where: { id: memberId, userId, status: "pending" } });
  if (!member) throw notFoundError("Không tìm thấy lời mời");
  const wallet = await Wallet.findByPk(member.walletId);
  if (!wallet) {
    await member.destroy();
    throw notFoundError("Ví đã bị xóa");
  }
  if (!accept) {
    await member.destroy();
  } else {
    await member.update({ status: "active", respondedAt: new Date() });
  }
  const user = await User.findByPk(userId, { attributes: ["displayName"] });
  await createNotification(wallet.userId, {
    type: "system",
    severity: accept ? "success" : "info",
    title: accept ? "Đã nhận lời dùng chung ví" : "Lời mời bị từ chối",
    message: `${user?.displayName || "Người được mời"} ${accept ? "đã tham gia" : "đã từ chối"} ví "${wallet.name}".`,
    relatedEntity: { entityType: "wallet", entityId: wallet.id },
  });
  emitDataChanged(wallet.userId, { entity: "member", action: accept ? "accept" : "decline", walletIds: [wallet.id] });
  return { accepted: accept, walletId: wallet.id };
};

/** Chu vi doi quyen thanh vien: editor (ghi chep) / viewer (chi xem) */
export const updateMemberRole = async (ownerId, walletId, memberId, role) => {
  await ownWalletOrThrow(ownerId, walletId);
  const member = await WalletMember.findOne({ where: { id: memberId, walletId } });
  if (!member) throw notFoundError("Không tìm thấy thành viên");
  await member.update({ role });
  emitDataChanged(member.userId, { entity: "member", action: "role", walletIds: [Number(walletId)] });
  return member;
};

/** Chu vi xoa thanh vien, hoac thanh vien tu roi vi */
export const removeMember = async (actorId, walletId, memberId) => {
  const wallet = await Wallet.findByPk(walletId);
  if (!wallet) throw notFoundError("Không tìm thấy ví");
  const member = await WalletMember.findOne({ where: { id: memberId, walletId: wallet.id } });
  if (!member) throw notFoundError("Không tìm thấy thành viên");
  const isOwner = wallet.userId === actorId;
  // Nguoi khac (khong phai chu, khong phai chinh thanh vien do) -> bao 404, khong lo thong tin
  if (!isOwner && member.userId !== actorId) throw notFoundError("Không tìm thấy thành viên");
  await member.destroy();
  emitDataChanged([wallet.userId, member.userId], { entity: "member", action: "remove", walletIds: [wallet.id] });
  return { left: !isOwner };
};

/** Vi nguoi khac chia se cho user (dang hoat dong) */
export const listSharedWallets = async (userId) => {
  const rows = await WalletMember.findAll({
    where: { userId, status: "active" },
    include: [{ model: Wallet, include: [{ model: User, attributes: ["id", "displayName"] }] }],
  });
  return rows
    .filter((r) => r.Wallet)
    .map((r) => ({
      ...r.Wallet.toJSON(),
      User: undefined,
      shared: true,
      sharedRole: r.role,
      membershipId: r.id,
      owner: r.Wallet.User ? { id: r.Wallet.User.id, displayName: r.Wallet.User.displayName } : null,
    }));
};

/** Danh muc cua chu vi (thanh vien chon danh muc khi ghi vao vi chia se) */
export const listWalletCategories = async (userId, walletId) => {
  const { wallet } = await getWalletAccess(userId, walletId);
  return Category.findAll({
    where: { userId: wallet.userId },
    attributes: ["id", "name", "type", "icon", "color", "parentId"],
    order: [["type", "ASC"], ["sortOrder", "ASC"], ["name", "ASC"]],
  });
};

/** Xoa vi -> xoa luon thanh vien (vi soft-delete nen cascade khong chay) */
export const removeAllMembers = async (walletId, { transaction } = {}) =>
  WalletMember.destroy({ where: { walletId }, transaction });

