import fs from "node:fs";
import { Sequelize } from "sequelize";
import env from "./env.js";
import { logger } from "../utils/logger.js";

/**
 * CA cua MySQL (Aiven: tai "CA certificate" trong trang dich vu). Nhan noi dung PEM
 * (cho phep "\n" viet tat trong bien moi truong), base64 cua PEM, hoac duong dan file.
 */
export const readDbCa = (value) => {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const pem = (text) => `${text.trim()}\n`;
  if (raw.includes("BEGIN CERTIFICATE")) return pem(raw.replace(/\\n/g, "\n"));
  if (fs.existsSync(raw)) return pem(fs.readFileSync(raw, "utf8"));
  const decoded = Buffer.from(raw, "base64").toString("utf8");
  if (decoded.includes("BEGIN CERTIFICATE")) return pem(decoded);
  throw new Error("DB_SSL_CA không phải chứng chỉ PEM, base64 của PEM hay đường dẫn file hợp lệ");
};

/** TLS toi MySQL: co CA -> xac minh chung chi may chu (chong MITM); chi DB_SSL=true -> ma hoa nhung khong xac minh */
export const dbSslOptions = () => {
  if (env.DB_SSL !== "true") return {};
  const ca = readDbCa(env.DB_SSL_CA);
  if (ca) return { dialectOptions: { ssl: { ca, rejectUnauthorized: true } } };
  if (env.NODE_ENV === "production") {
    logger.warn("DB_SSL=true nhưng thiếu DB_SSL_CA: kết nối được mã hoá nhưng KHÔNG xác minh chứng chỉ máy chủ. Đặt DB_SSL_CA bằng CA của nhà cung cấp MySQL.");
  }
  return { dialectOptions: { ssl: { rejectUnauthorized: false } } };
};

const sequelize = new Sequelize(env.DB_NAME, env.DB_USER, env.DB_PASSWORD, {
  host: env.DB_HOST,
  port: env.DB_PORT,
  dialect: "mysql",
  logging: false,
  define: {
    underscored: false,
    timestamps: true,
    charset: "utf8mb4",
    collate: "utf8mb4_unicode_ci",
  },
  pool: {
    max: 10,
    min: 0,
    acquire: 30000,
    idle: 10000,
  },
  ...dbSslOptions(),
});

export const connectDB = async () => {
  try {
    await sequelize.authenticate();
    logger.info(`✓ Kết nối MySQL thành công (${env.DB_HOST}/${env.DB_NAME})`);
  } catch (err) {
    logger.error(`✗ Không kết nối được MySQL: ${err.message}`);
    process.exit(1);
  }
};

export default sequelize;
