import { DataTypes } from "sequelize";

/**
 * Moi bien dong so du nhan tu webhook (da chuan hoa). Unique (userId, provider, externalId):
 * nha cung cap gui lai (retry) khong tao giao dich trung.
 * status: imported (da tao giao dich) | matched (lien ket giao dich nhap tay san co)
 *       | ignored (tai khoan chua gan vi) | failed (loi - co the nhap lai)
 */
export const BANK_EVENT_STATUSES = ["imported", "matched", "ignored", "failed"];

export default (sequelize) =>
  sequelize.define(
    "BankEvent",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      connectionId: { type: DataTypes.INTEGER, allowNull: false },
      provider: { type: DataTypes.STRING(20), allowNull: false },
      externalId: { type: DataTypes.STRING(100), allowNull: false },
      accountNumber: { type: DataTypes.STRING(40), allowNull: true },
      bankName: { type: DataTypes.STRING(60), allowNull: true },
      type: { type: DataTypes.ENUM("income", "expense"), allowNull: false },
      amount: { type: DataTypes.DECIMAL(18, 2), allowNull: false },
      description: { type: DataTypes.STRING(255), allowNull: true },
      reference: { type: DataTypes.STRING(100), allowNull: true },
      balanceAfter: { type: DataTypes.DECIMAL(18, 2), allowNull: true },
      occurredDate: { type: DataTypes.DATEONLY, allowNull: false },
      occurredTime: { type: DataTypes.TIME, allowNull: true },
      status: { type: DataTypes.ENUM(...BANK_EVENT_STATUSES), allowNull: false },
      walletId: { type: DataTypes.INTEGER, allowNull: true },
      transactionId: { type: DataTypes.INTEGER, allowNull: true },
      // tien vao co ma QR cua khoan no -> da gach no nay
      debtId: { type: DataTypes.INTEGER, allowNull: true },
      error: { type: DataTypes.STRING(255), allowNull: true },
    },
    {
      tableName: "bank_events",
      timestamps: true,
      indexes: [
        { name: "uq_bank_events_external", unique: true, fields: ["userId", "provider", "externalId"] },
        { fields: ["connectionId", "createdAt"] },
        { fields: ["transactionId"] },
      ],
    }
  );
