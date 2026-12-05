/**
 * Ket noi MySQL/MariaDB dung chung cho toan backend (Sequelize).
 * - `sequelize` (mac dinh): doi tuong ket noi duy nhat, moi model define tren no.
 * - `connectDB`: kiem tra ket noi luc khoi dong server.
 * - `readDbCa` / `dbSslOptions`: bat TLS toi DB (Aiven) va xac minh chung chi neu co CA.
 */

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
  // Chuan hoa PEM: bo khoang trang thua, ket thuc bang dung 1 dong xuong
  const pem = (text) => `${text.trim()}\n`;
  // 1) Noi dung PEM dan thang (cho phep "\n" viet tat khi dan vao 1 dong bien moi truong)
  if (raw.includes("BEGIN CERTIFICATE")) return pem(raw.replace(/\\n/g, "\n"));
  // 2) Duong dan toi file .pem tren may chu
  if (fs.existsSync(raw)) return pem(fs.readFileSync(raw, "utf8"));
  // 3) Base64 cua PEM (de dan vao giao dien Render/Vercel khong bi vo dong)
  const decoded = Buffer.from(raw, "base64").toString("utf8");
  if (decoded.includes("BEGIN CERTIFICATE")) return pem(decoded);
  throw new Error("DB_SSL_CA không phải chứng chỉ PEM, base64 của PEM hay đường dẫn file hợp lệ");
};

/** TLS toi MySQL: co CA -> xac minh chung chi may chu (chong MITM); chi DB_SSL=true -> ma hoa nhung khong xac minh */
export const dbSslOptions = () => {
  // Khong bat TLS (vd MySQL chay trong Docker o may)
  if (env.DB_SSL !== "true") return {};
  const ca = readDbCa(env.DB_SSL_CA);
  if (ca) return { dialectOptions: { ssl: { ca, rejectUnauthorized: true } } };
  if (env.NODE_ENV === "production") {
    logger.warn("DB_SSL=true nhưng thiếu DB_SSL_CA: kết nối được mã hoá nhưng KHÔNG xác minh chứng chỉ máy chủ. Đặt DB_SSL_CA bằng CA của nhà cung cấp MySQL.");
  }
  // Co ma hoa duong truyen nhung chap nhan moi chung chi (kem an toan hon co CA)
  return { dialectOptions: { ssl: { rejectUnauthorized: false } } };
};

// Doi tuong ket noi duy nhat cua app (tu quan ly pool ket noi)
const sequelize = new Sequelize(env.DB_NAME, env.DB_USER, env.DB_PASSWORD, {
  host: env.DB_HOST,
  port: env.DB_PORT,
  dialect: "mysql",
  logging: false,  // khong in cau SQL ra log (qua nhieu, de lo du lieu)
  define: {
    underscored: false,  // ten cot giu camelCase nhu trong model (userId, createdAt...)
    timestamps: true,  // moi bang co createdAt/updatedAt
    charset: "utf8mb4",  // luu duoc tieng Viet co dau va emoji
    collate: "utf8mb4_unicode_ci",
  },
  pool: {
    max: 10,  // toi da 10 ket noi dong thoi
    min: 0,  // khong giu ket noi khi ranh
    acquire: 30000,  // cho toi da 30s de muon 1 ket noi truoc khi bao loi
    idle: 10000,  // ket noi ranh qua 10s thi dong
  },
  ...dbSslOptions(),
});

/**
 * Kiem tra ket noi luc khoi dong. Khong ket noi duoc thi thoat ngay (Render/Docker se khoi dong lai)
 * thay vi chay mot server khong dung duoc.
 */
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
