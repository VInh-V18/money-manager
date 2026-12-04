import { DataTypes } from "sequelize";

/**
 * P3 bao mat: lich su dang nhap ghi nhan passkey. Bang passkeys / passkey_challenges moi
 * do sequelize.sync() tao.
 */
const LOGIN_STATUSES = ["SUCCESS", "FAILED_PASSWORD", "FAILED_USER", "LOCKED", "FAILED_2FA", "OAUTH_SUCCESS", "OAUTH_FAILED"];

export const up = async ({ context: qi }) => {
  const history = await qi.describeTable("login_history").catch(() => null);
  if (history?.status && !String(history.status.type).includes("PASSKEY_SUCCESS")) {
    await qi.changeColumn("login_history", "status", {
      type: DataTypes.ENUM(...LOGIN_STATUSES, "PASSKEY_SUCCESS", "PASSKEY_FAILED"),
      allowNull: false,
    });
  }
};

export const down = async ({ context: qi }) => {
  await qi.sequelize.query("UPDATE login_history SET status = 'SUCCESS' WHERE status = 'PASSKEY_SUCCESS'");
  await qi.sequelize.query("UPDATE login_history SET status = 'FAILED_PASSWORD' WHERE status = 'PASSKEY_FAILED'");
  await qi.changeColumn("login_history", "status", { type: DataTypes.ENUM(...LOGIN_STATUSES), allowNull: false });
};
