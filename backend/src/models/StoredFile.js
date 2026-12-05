import { DataTypes } from "sequelize";

/**
 * File nguoi dung tai len (avatar, anh hoa don) luu trong DB:
 *   - Ben vung khi deploy lai (Render khong co o dia luu tru)
 *   - id ngau nhien (UUID v4) + chi chu so huu duoc tai -> khong lo hoa don
 */
export default (sequelize) => {
  const StoredFile = sequelize.define(
    "StoredFile",
    {
      id: { type: DataTypes.STRING(36), primaryKey: true },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      kind: { type: DataTypes.ENUM("avatar", "receipt"), allowNull: false },
      mimeType: { type: DataTypes.STRING(50), allowNull: false },
      size: { type: DataTypes.INTEGER, allowNull: false },
      data: { type: DataTypes.BLOB("medium"), allowNull: false },
    },
    {
      tableName: "stored_files",
      timestamps: true,
      updatedAt: false,
      indexes: [{ fields: ["userId", "kind"] }, { fields: ["createdAt"] }],
      defaultScope: { attributes: { exclude: ["data"] } },
      scopes: { withData: { attributes: { include: ["data"] } } },
    }
  );
  return StoredFile;
};
