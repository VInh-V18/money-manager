/**
 * Bang debts: khoan no - minh no nguoi khac hoac nguoi khac no minh. Tra no (debtService) co the tru/cong vi
 * va tao giao dich; khoan sinh ra tu chia tien nhom co billSplitId. Xoa mem.
 */

import { DataTypes } from "sequelize";

export default (sequelize) => {
  const Debt = sequelize.define(
    "Debt",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      walletId: { type: DataTypes.INTEGER, allowNull: true },

      // owed_by_me = minh no nguoi khac; owed_to_me = nguoi khac no minh
      type: {
        type: DataTypes.ENUM("owed_by_me", "owed_to_me"),
        allowNull: false,
      },
      personName: { type: DataTypes.STRING(150), allowNull: false },
      personPhone: { type: DataTypes.STRING(20), allowNull: true },

      amount: { type: DataTypes.DECIMAL(18, 2), allowNull: false },
      paidAmount: { type: DataTypes.DECIMAL(18, 2), defaultValue: 0 },
      // amount - paidAmount = con lai (tinh trong service)

      borrowedDate: { type: DataTypes.DATEONLY, allowNull: false },
      dueDate: { type: DataTypes.DATEONLY, allowNull: true },
      interestRate: { type: DataTypes.DECIMAL(5, 2), allowNull: true, defaultValue: 0 },  // lai suat %/nam: tinh tien lai hien thi (debtController)
      interestType: {
        type: DataTypes.ENUM("none", "simple", "compound"),
        defaultValue: "none",
      },

      status: {
        type: DataTypes.ENUM("active", "paid", "overdue"),
        defaultValue: "active",
      },
      note: { type: DataTypes.STRING(500), allowNull: true },
      lastDueNotifiedDate: { type: DataTypes.DATEONLY, allowNull: true },  // ngay da nhac den han gan nhat (khong nhac lap trong ngay)
      // khoan nay sinh ra tu lan chia tien nao (neu co)
      billSplitId: { type: DataTypes.INTEGER, allowNull: true },
      // ma ngan trong noi dung chuyen khoan VietQR -> webhook ngan hang tu gach no
      paymentCode: { type: DataTypes.STRING(12), allowNull: true },
    },
    {
      tableName: "debts",
      timestamps: true,
      paranoid: true,
      indexes: [
        { fields: ["userId"] },
        { fields: ["userId", "status"] },
        { fields: ["userId", "status", "dueDate"] },
        { fields: ["dueDate"] },
        // KHONG khai bao index cho cot them bang migration (paymentCode, billSplitId): sync() chay
        // TRUOC migration va tu them index con thieu -> loi vi cot chua co. Tao trong ensureIndexes().
      ],
    }
  );

  return Debt;
};
