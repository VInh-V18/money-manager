// @ts-check
/** Bo nho dai han cua tro ly AI: them / liet ke / xoa ghi nho, chan luu thong tin bi mat (mat khau, so the...). */

import { AiMemory } from "../models/index.js";
import { badRequest, notFoundError } from "../utils/errors.js";

export const MAX_MEMORIES = 50;
/** so ghi nho moi nhat dua vao system prompt */
export const PROMPT_MEMORIES = 25;

// Khong luu bi mat vao bo nho AI (mat khau, OTP, so the/tai khoan...)
// ("pin" tieng Viet con la pin dien thoai -> chi chan "ma pin", "pin: 1234"...)
const SECRET_PATTERNS = [
  /\b(?:\d[ -]?){12,19}\b/, // so the / so tai khoan dai
  /m[aậ]t\s*kh[aẩ]u|password|passcode|m[aã]\s*pin\b|\bpin\s*(?:code|[:=]|\d)|\botp\b|m[aã]\s*x[aá]c\s*(?:nh[aậ]n|th[uự]c)|\bcv[vc]\d?\b/i,
];

/** @param {unknown} content @returns {string} noi dung da chuan hoa */
export const assertSafeMemory = (content) => {
  const text = String(content || "").normalize("NFC").replace(/\s+/g, " ").trim();
  if (text.length < 3) throw badRequest("Nội dung ghi nhớ quá ngắn");
  if (text.length > 300) throw badRequest("Nội dung ghi nhớ tối đa 300 ký tự");
  if (SECRET_PATTERNS.some((re) => re.test(text))) {
    throw badRequest("Không lưu mật khẩu, mã OTP, số thẻ hay số tài khoản vào bộ nhớ AI");
  }
  return text;
};

/** @param {number} userId @param {number} [limit] */
export const listMemories = (userId, limit = MAX_MEMORIES) =>
  AiMemory.findAll({ where: { userId }, order: [["updatedAt", "DESC"]], limit });

/**
 * @param {number} userId
 * @param {{ content: string, category?: "preference" | "goal" | "fact", source?: "user" | "agent" }} memory
 */
export const addMemory = async (userId, { content, category = "fact", source = "agent" }) => {
  const text = assertSafeMemory(content);
  // trung noi dung -> cap nhat thoi gian thay vi them ban sao
  const existing = await AiMemory.findOne({ where: { userId, content: text } });
  if (existing) {
    existing.changed("updatedAt", true);
    await existing.save();
    return existing;
  }
  const count = await AiMemory.count({ where: { userId } });
  if (count >= MAX_MEMORIES) {
    // bo nho day -> bo dieu cu nhat do AI tu ghi (giu dieu nguoi dung tu them)
    const oldest = await AiMemory.findOne({ where: { userId, source: "agent" }, order: [["updatedAt", "ASC"]] });
    if (!oldest) throw badRequest(`Bộ nhớ AI đã đủ ${MAX_MEMORIES} mục — hãy xóa bớt trong Cài đặt`);
    await oldest.destroy();
  }
  return AiMemory.create({ userId, content: text, category, source });
};

/** @param {number} userId @param {number} id */
export const deleteMemory = async (userId, id) => {
  if (!Number.isInteger(id) || id <= 0) throw notFoundError("Không tìm thấy mục ghi nhớ");
  const deleted = await AiMemory.destroy({ where: { id, userId } });
  if (!deleted) throw notFoundError("Không tìm thấy mục ghi nhớ");
  return true;
};

/** @param {number} userId */
export const clearMemories = (userId) => AiMemory.destroy({ where: { userId } });
