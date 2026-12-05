/**
 * Bang transactions: giao dich thu / chi. Moi giao dich lam thay doi so du 1 vi (qua transactionService).
 * Chuyen tien giua 2 vi nam o bang wallet_transfers, khong phai o day. Xoa mem: thung rac khoi phuc duoc.
 */

import { DataTypes } from "sequelize";

export default (sequelize) => {
  const Transaction = sequelize.define(
    "Transaction",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },  // chu so (vi chia se: luon la chu vi)
      walletId: { type: DataTypes.INTEGER, allowNull: false },
      categoryId: { type: DataTypes.INTEGER, allowNull: true },

      type: {
        type: DataTypes.ENUM("income", "expense"),
        allowNull: false,
      },
      // sub-type cho phep mo rong: bat ky, theo ngay, theo gio, co dinh, freelancer ...
      // -> giup tinh nang "thu nhap theo gio/ngay" trong prompt
      subType: {
        type: DataTypes.ENUM(
          "regular",
          "daily_wage",
          "hourly_wage",
          "bonus",
          "freelance",
          "salary",
          "gift",
          "refund",
          "fixed",
          "transfer_fee",
          "other"
        ),
        defaultValue: "regular",
      },
      amount: { type: DataTypes.DECIMAL(18, 2), allowNull: false },  // so tien theo loai tien cua vi, luon duong
      // so tien quy doi ve tien te chinh cua user (bao cao, ngan sach dung cot nay);
      // NULL = chua co ty gia de quy doi (job ty gia se bu sau)
      baseAmount: { type: DataTypes.DECIMAL(18, 2), allowNull: true },
      fxRate: { type: DataTypes.DECIMAL(24, 10), allowNull: true },  // ty gia da dung: baseAmount = amount * fxRate
      // vi chia se: thanh vien nao da ghi giao dich (userId luon la chu vi)
      createdByUserId: { type: DataTypes.INTEGER, allowNull: true },
      description: { type: DataTypes.STRING(255), allowNull: true },
      note: { type: DataTypes.STRING(1000), allowNull: true },
      transactionDate: { type: DataTypes.DATEONLY, allowNull: false },  // ngay phat sinh (theo lich, khong co gio)
      transactionTime: { type: DataTypes.TIME, allowNull: true },
      receiptUrl: { type: DataTypes.TEXT, allowNull: true },  // anh hoa don: /api/files/<id>
      idempotencyKey: { type: DataTypes.STRING(100), allowNull: true },  // khoa chong tao trung khi app gui lai cung 1 yeu cau
      checksum: { type: DataTypes.STRING(64), allowNull: true },  // dau van tay noi dung (phat hien giao dich trung khi nhap sao ke)
      // de track giao dich tao tu chi co dinh -> de undo neu can
      fixedExpenseId: { type: DataTypes.INTEGER, allowNull: true },
      // metadata phu cho thu nhap theo gio/ngay
      // vd: { hourlyRate: 50000, hours: 4, shift: "sang" }
      metadata: { type: DataTypes.JSON, allowNull: true },
    },
    {
      tableName: "transactions",
      timestamps: true,
      paranoid: true,
      indexes: [
        { fields: ["userId"] },
        { fields: ["userId", "transactionDate"] },
        { fields: ["userId", "transactionDate", "createdAt"] },
        { fields: ["userId", "type", "transactionDate"] },
        { fields: ["userId", "walletId", "transactionDate"] },
        { fields: ["userId", "categoryId", "transactionDate"] },
        { fields: ["userId", "amount"] },
        { unique: true, fields: ["userId", "idempotencyKey"] },
        { fields: ["userId", "checksum", "transactionDate"] },
        { fields: ["walletId"] },
        { fields: ["categoryId"] },
        { fields: ["type"] },
        // bao cao: SUM(baseAmount) theo ngay/loai/danh muc doc thang tu index (khong cham bang)
        { name: "idx_tx_report_cover", fields: ["userId", "transactionDate", "deletedAt", "type", "categoryId", "baseAmount"] },
        // thung rac
        { name: "idx_tx_user_deleted", fields: ["userId", "deletedAt"] },
      ],
    }
  );

  return Transaction;
};
