/** Job don dep: OTP / phien / file mo coi / su kien ngan hang cu, phien chat AI cu */
import { Op } from "sequelize";
import { AiChatSession, AiPendingAction, BankEvent, JobRun, Otp, RefreshToken } from "../../models/index.js";
import { cleanupOrphanReceipts } from "../../services/fileService.js";
import { cleanupPasskeyChallenges } from "../../services/passkeyService.js";

/**
 * Job 4: Dọn dẹp OTP / session hết hạn — 02:00 mỗi ngày
 */
export const securityCleanupJob = async () => {
  const now = new Date();
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [deletedOtp, [revokedSessions]] = await Promise.all([
    Otp.destroy({
      where: {
        [Op.or]: [{ expiresAt: { [Op.lt]: now } }, { used: true, createdAt: { [Op.lt]: oneDayAgo } }],
      },
    }),
    RefreshToken.update(
      { revoked: true, revokedAt: now },
      { where: { revoked: false, expiresAt: { [Op.lt]: now } } },
    ),
  ]);

  const orphanReceipts = await cleanupOrphanReceipts(24);
  const expiredPasskeyChallenges = await cleanupPasskeyChallenges();
  const [expiredActions] = await AiPendingAction.update(
    { status: "expired", resolvedAt: now },
    { where: { status: "pending", expiresAt: { [Op.lt]: now } } },
  );

  // bien dong ngan hang da xu ly: giu 180 ngay (giao dich da ghi van con trong so)
  const prunedBankEvents = await BankEvent.destroy({
    where: { createdAt: { [Op.lt]: new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000) } },
  });

  // lich su job: giu 30 ngay
  const prunedJobRuns = await JobRun.destroy({
    where: { startedAt: { [Op.lt]: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000) } },
  });
  return { deletedOtp, revokedSessions, orphanReceipts, expiredActions, prunedJobRuns, expiredPasskeyChallenges, prunedBankEvents };
};

/**
 * Job 8: Dọn dẹp phiên chat AI cũ (> 90 ngày) — 03:00 ngày 1 mỗi tháng
 */
export const aiSessionCleanupJob = async () => {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 90);
  const deleted = await AiChatSession.destroy({
    where: { updatedAt: { [Op.lt]: cutoff } },
  });
  await AiPendingAction.destroy({ where: { updatedAt: { [Op.lt]: cutoff }, status: { [Op.ne]: "pending" } } });
  return { deletedSessions: deleted };
};
