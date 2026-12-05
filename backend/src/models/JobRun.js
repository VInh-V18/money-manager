import { DataTypes } from "sequelize";

/**
 * Lich su chay job nen (cron/queue): de admin thay job nao loi, chay cham, hay
 * "im lang" khong chay (vd instance ngu tren Render) va de canh bao khong bi spam.
 */
export default (sequelize) =>
  sequelize.define(
    "JobRun",
    {
      id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
      jobName: { type: DataTypes.STRING(64), allowNull: false },
      status: {
        type: DataTypes.ENUM("running", "success", "partial", "failed"),
        allowNull: false,
        defaultValue: "running",
      },
      trigger: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "schedule" },
      startedAt: { type: DataTypes.DATE, allowNull: false },
      finishedAt: { type: DataTypes.DATE, allowNull: true },
      durationMs: { type: DataTypes.INTEGER, allowNull: true },
      summary: { type: DataTypes.JSON, allowNull: true },
      error: { type: DataTypes.TEXT, allowNull: true },
      instance: { type: DataTypes.STRING(120), allowNull: true },
      alerted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    },
    {
      tableName: "job_runs",
      timestamps: false,
      indexes: [{ fields: ["jobName", "startedAt"] }, { fields: ["startedAt"] }],
    }
  );
