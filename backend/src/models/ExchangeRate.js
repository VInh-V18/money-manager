import { DataTypes } from "sequelize";

/**
 * Ty gia theo ngay, luu theo dang "so don vi `quote` doi 1 USD" (vd VND 25400,
 * EUR 0.92). Quy doi A -> B = rate[B] / rate[A]. USD co rate 1 (ngam dinh).
 */
export default (sequelize) =>
  sequelize.define(
    "ExchangeRate",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      quote: { type: DataTypes.STRING(3), allowNull: false },
      rate: { type: DataTypes.DECIMAL(24, 10), allowNull: false },
      rateDate: { type: DataTypes.DATEONLY, allowNull: false },
      source: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "api" },
    },
    {
      tableName: "exchange_rates",
      timestamps: true,
      indexes: [{ unique: true, fields: ["quote", "rateDate"] }, { fields: ["rateDate"] }],
    }
  );
