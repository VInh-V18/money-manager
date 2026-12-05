/** Dang ky tai khoan + bo danh muc mac dinh cho nguoi dung moi */
import { Op } from "sequelize";
import { Category, sequelize, User } from "../../models/index.js";
import { hashPassword } from "../../utils/bcrypt.js";
import env from "../../config/env.js";
import { conflictError } from "../../utils/errors.js";
import { logger } from "../../utils/logger.js";
import { assertStrongPassword } from "./password.js";
import { issueOtp } from "./otp.js";

const DEFAULT_INCOME_CATS = [
  { name: "Lương", icon: "briefcase", color: "#10B981" },
  { name: "Thưởng", icon: "gift", color: "#10B981" },
  { name: "Làm thêm", icon: "clock", color: "#10B981" },
  { name: "Freelance", icon: "laptop", color: "#10B981" },
  { name: "Bán hàng", icon: "shopping-bag", color: "#10B981" },
  { name: "Được cho", icon: "heart", color: "#10B981" },
  { name: "Hoàn tiền", icon: "rotate-ccw", color: "#10B981" },
  { name: "Khác", icon: "more-horizontal", color: "#10B981" },
];

const DEFAULT_EXPENSE_CATS = [
  { name: "Ăn uống", icon: "utensils", color: "#EF4444" },
  { name: "Đi lại", icon: "car", color: "#F97316" },
  { name: "Nhà ở", icon: "home", color: "#A855F7" },
  { name: "Học tập", icon: "book", color: "#3B82F6" },
  { name: "Giải trí", icon: "music", color: "#EC4899" },
  { name: "Mua sắm", icon: "shopping-cart", color: "#F59E0B" },
  { name: "Sức khỏe", icon: "heart-pulse", color: "#14B8A6" },
  { name: "Gia đình", icon: "users", color: "#8B5CF6" },
  { name: "Trả nợ", icon: "credit-card", color: "#DC2626" },
  { name: "Khác", icon: "more-horizontal", color: "#6B7280" },
];

/** Danh muc thu / chi tao san cho tai khoan moi (isSystem: khong xoa duoc) */
export const createDefaultCategories = (userId) => [
  ...DEFAULT_INCOME_CATS.map((c, i) => ({
    ...c,
    userId,
    type: "income",
    isSystem: true,
    sortOrder: i,
  })),
  ...DEFAULT_EXPENSE_CATS.map((c, i) => ({
    ...c,
    userId,
    type: "expense",
    isSystem: true,
    sortOrder: i,
  })),
];

/**
 * Dang ky:
 *   - Tao user da verify
 *   - Tao 18 danh muc mac dinh (10 chi + 8 thu) -> de user dung ngay
 */
export const signUpService = async ({ username, email, password, displayName }) => {
  assertStrongPassword(password, { email, username });

  // check trung username/email
  const existing = await User.findOne({
    where: { [Op.or]: [{ email }, { username }] },
  });
  if (existing) {
    throw conflictError(
      existing.email === email
        ? "Email đã được đăng ký"
        : "Username đã được sử dụng"
    );
  }

  const verificationRequired = env.REQUIRE_EMAIL_VERIFICATION;

  // tao trong transaction de neu loi giua chung -> rollback
  const user = await sequelize.transaction(async (dbTx) => {
    const created = await User.create(
      {
        username,
        email,
        hashedPassword: await hashPassword(password),
        displayName,
        isVerified: !verificationRequired,
        passwordChangedAt: new Date(),
      },
      { transaction: dbTx }
    );

    // tao danh muc mac dinh cho user moi
    await Category.bulkCreate(createDefaultCategories(created.id), { transaction: dbTx });

    return created;
  });

  if (verificationRequired) {
    // gui OTP; loi SMTP khong lam hong dang ky (user co the bam "gui lai")
    await issueOtp(user, "verify_email").catch((err) =>
      logger.warn(`[signup] không gửi được OTP xác thực: ${err.message}`)
    );
  }
  return { user, verificationRequired };
};
