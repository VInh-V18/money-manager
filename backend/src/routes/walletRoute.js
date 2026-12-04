import express from "express";
import * as ctrl from "../controllers/walletController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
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

router.get("/", ctrl.listWallets);
router.post("/", validate(createWalletSchema), ctrl.createWallet);

// chuyen tien (dat truoc /:id de tranh ham nham)
router.post("/transfer", validate(transferWalletSchema), ctrl.transferMoney);

// vi chia se (dat truoc "/:id")
router.get("/shared/invitations", ctrl.getInvitations);
router.post("/shared/invitations/:memberId/accept", ctrl.acceptInvitation);
router.post("/shared/invitations/:memberId/decline", ctrl.declineInvitation);

router.get("/:id", ctrl.getWallet);
router.put("/:id", validate(updateWalletSchema), ctrl.updateWallet);
router.delete("/:id", ctrl.deleteWallet);

router.get("/:id/history", ctrl.getWalletHistory);
router.get("/:id/balance-history", ctrl.getWalletBalanceHistory);
router.post("/:id/reconcile", validate(reconcileWalletSchema), ctrl.reconcile);
router.get("/:id/reconciliations", ctrl.listWalletReconciliations);
router.get("/:id/members", ctrl.getMembers);
router.post("/:id/members", validate(inviteMemberSchema), ctrl.addMember);
router.patch("/:id/members/:memberId", validate(memberRoleSchema), ctrl.changeMemberRole);
router.delete("/:id/members/:memberId", ctrl.deleteMember);
router.get("/:id/categories", ctrl.getWalletCategories);

export default router;
