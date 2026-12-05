/** Route /api/wallets: vi (CRUD), chuyen tien giua vi, doi soat so du, lich su, vi chia se (moi / thanh vien). */

import express from "express";
import * as ctrl from "../controllers/walletController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { HOUR, byUser, createRateLimiter } from "../middlewares/rateLimiters.js";
import { validate } from "../middlewares/validateMiddleware.js";
import {
  reconcileWalletSchema,
  inviteMemberSchema,
  memberRoleSchema,
  createWalletSchema,
  updateWalletSchema,
  transferWalletSchema,
} from "../validations/walletValidation.js";

const router = express.Router();
router.use(protectedRoute);

// moi bang email -> bao "chua dang ky" la cach do email ton tai: gioi han 20 lan / gio / nguoi
const inviteLimiter = createRateLimiter({
  name: "wallet-invite",
  windowMs: HOUR,
  limit: 20,
  key: byUser,
  message: "Bạn đã gửi quá nhiều lời mời, hãy thử lại sau 1 giờ",
});

// Danh sach vi + tong so du quy doi
router.get("/", ctrl.listWallets);
// Tao vi
router.post("/", validate(createWalletSchema), ctrl.createWallet);

// chuyen tien (dat truoc /:id de tranh ham nham)
// Chuyen tien giua hai vi (khac tien te thi quy doi)
router.post("/transfer", validate(transferWalletSchema), ctrl.transferMoney);

// vi chia se (dat truoc "/:id")
// Loi moi vi chung dang cho
router.get("/shared/invitations", ctrl.getInvitations);
// Nhan loi moi vi chung
router.post("/shared/invitations/:memberId/accept", ctrl.acceptInvitation);
// Tu choi loi moi vi chung
router.post("/shared/invitations/:memberId/decline", ctrl.declineInvitation);

// Chi tiet vi
router.get("/:id", ctrl.getWallet);
// Sua vi
router.put("/:id", validate(updateWalletSchema), ctrl.updateWallet);
// Xoa vi (chi khi chua co giao dich)
router.delete("/:id", ctrl.deleteWallet);

// Lich su giao dich cua vi
router.get("/:id/history", ctrl.getWalletHistory);
// Lich su bien dong so du
router.get("/:id/balance-history", ctrl.getWalletBalanceHistory);
// Doi soat so du thuc te, tao giao dich dieu chinh
router.post("/:id/reconcile", validate(reconcileWalletSchema), ctrl.reconcile);
// Lich su doi soat
router.get("/:id/reconciliations", ctrl.listWalletReconciliations);
// Thanh vien vi chung
router.get("/:id/members", ctrl.getMembers);
// Moi thanh vien vao vi chung
router.post("/:id/members", inviteLimiter, validate(inviteMemberSchema), ctrl.addMember);
// Doi vai tro thanh vien
router.patch("/:id/members/:memberId", validate(memberRoleSchema), ctrl.changeMemberRole);
// Go thanh vien / roi vi chung
router.delete("/:id/members/:memberId", ctrl.deleteMember);
// Danh muc dung duoc trong vi chung
router.get("/:id/categories", ctrl.getWalletCategories);

export default router;
