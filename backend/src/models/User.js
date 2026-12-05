/**
 * Bang users: tai khoan dang nhap. Moi du lieu tai chinh (vi, giao dich...) deu gan userId cua bang nay
 * va bi xoa theo (CASCADE) khi xoa tai khoan. toJSON da loai truong bi mat nen tra thang ra API duoc.
 */

import { DataTypes } from "sequelize";

export default (sequelize) => {
  const User = sequelize.define(
    "User",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      username: { type: DataTypes.STRING(100), allowNull: false, unique: "uniq_users_username" },
      email: { type: DataTypes.STRING(255), allowNull: false, unique: "uniq_users_email" },
      hashedPassword: { type: DataTypes.STRING(255), allowNull: false },  // bcrypt, khong bao gio luu ban ro
      displayName: { type: DataTypes.STRING(255), allowNull: false },
      // tien te quy doi cho tong so du / bao cao / ngan sach (vi ngoai te duoc quy doi ve day)
      baseCurrency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: "VND" },
      avatarUrl: { type: DataTypes.TEXT, allowNull: true },  // duong dan /api/files/<id> cua anh dai dien
      avatarId: { type: DataTypes.STRING(255), allowNull: true },  // id ban ghi stored_files cua anh dai dien
      bio: { type: DataTypes.STRING(500), allowNull: true },
      phone: { type: DataTypes.STRING(20), allowNull: true, unique: "uniq_users_phone" },
      isVerified: { type: DataTypes.BOOLEAN, defaultValue: false },  // da xac thuc email (OTP) hoac dang nhap qua OAuth
      // Vai tro: USER/PREMIUM_USER = nguoi dung; ADMIN, SUPER_ADMIN, SUPPORT, AUDITOR = nhan vien (khu quan tri)
      role: {
        type: DataTypes.ENUM("USER", "ADMIN", "SUPER_ADMIN", "PREMIUM_USER", "SUPPORT", "AUDITOR"),
        allowNull: false,
        defaultValue: "USER",
      },
      failedLoginCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },  // so lan sai mat khau lien tiep (du 5 -> khoa tam)
      lockedUntil: { type: DataTypes.DATE, allowNull: true },  // dang bi khoa dang nhap toi thoi diem nay
      passwordChangedAt: { type: DataTypes.DATE, allowNull: true },  // token cap truoc moc nay bi tu choi (authMiddleware)
      defaultCurrency: { type: DataTypes.STRING(10), defaultValue: "VND" },  // loai tien mac dinh khi tao vi moi
      timezone: { type: DataTypes.STRING(50), defaultValue: "Asia/Ho_Chi_Minh" },
      twoFactorEnabled: { type: DataTypes.BOOLEAN, defaultValue: false },
      twoFactorSecret: { type: DataTypes.STRING(255), allowNull: true },  // bi mat TOTP (base32), chi co khi da bat 2FA
      // buoc thoi gian TOTP da dung gan nhat -> chong dung lai ma (replay)
      twoFactorLastStep: { type: DataTypes.BIGINT, allowNull: true },
      // da yeu cau xoa tai khoan: du lieu bi xoa vinh vien vao thoi diem nay (huy duoc truoc do)
      deletionScheduledAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "users",
      timestamps: true,
      indexes: [{ fields: ["role"] }],
    }
  );

  // Khong bao gio serialize bi mat ra JSON (res.json, log, backup...)
  const SENSITIVE_FIELDS = ["hashedPassword", "twoFactorSecret", "twoFactorLastStep"];
  // Ghi de toJSON cua moi ban ghi User: res.json(user) tu bo truong bi mat
  User.prototype.toJSON = function toJSON() {
    const values = { ...this.get() };
    for (const field of SENSITIVE_FIELDS) delete values[field];
    return values;
  };

  return User;
};
