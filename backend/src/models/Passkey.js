import { DataTypes } from "sequelize";

/** Passkey (WebAuthn) da dang ky: dang nhap khong mat khau, thay the ca buoc 2FA */
export default (sequelize) =>
  sequelize.define(
    "Passkey",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      // credential id (base64url) do trinh duyet cap - duy nhat toan he thong
      credentialId: { type: DataTypes.STRING(512), allowNull: false, unique: "uniq_passkeys_credential" },
      // khoa cong khai COSE (base64url) - khong phai bi mat
      publicKey: { type: DataTypes.TEXT, allowNull: false },
      // bo dem chu ky: giam / khong tang -> nghi ngo nhan ban authenticator
      counter: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
      transports: { type: DataTypes.JSON, allowNull: true },
      deviceType: { type: DataTypes.STRING(32), allowNull: true },
      backedUp: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      name: { type: DataTypes.STRING(100), allowNull: false },
      lastUsedAt: { type: DataTypes.DATE, allowNull: true },
    },
    { tableName: "passkeys", timestamps: true, indexes: [{ fields: ["userId"] }] }
  );
