/**
 * Doan danh muc cho mo ta giao dich, theo thu tu re -> dat: quy tac cua nguoi dung,
 * tu dien tu khoa (khong dau), roi moi goi LLM.
 */
import { matchCategoryRule } from "../services/categoryRuleService.js";
import { Category } from "../models/index.js";
import { generateJson } from "./llm/json.js";
import { isAiConfigured } from "./llm/index.js";
import { foldText } from "../utils/text.js";

export const normalizeText = foldText;

/** Doan thu hay chi tu cau chu (co tu "luong", "thuong", "nhan"... = thu; con lai mac dinh chi) */
export const inferType = (text) => {
  const normalized = normalizeText(text);
  const incomeWords = ["luong", "thu nhap", "nhan", "duoc tra", "thu tien", "bonus", "thuong"];
  return incomeWords.some((word) => normalized.includes(word)) ? "income" : "expense";
};

// Từ khóa dùng \b hoặc cụm từ đủ dài để tránh khớp nhầm substring
const KEYWORD_DICTIONARY = [
  {
    keys: ["an sang", "an trua", "an toi", "an vat", "com", "bun", "pho", "mi", "banh", "cafe", "ca phe", "tra sua", "nuoc ngot", "tra chanh", "beer", "bia", "nha hang", "quan an", "fastfood", "pizza", "burger", "sushi"],
    names: ["an uong", "an", "uong", "food", "nha hang"],
  },
  {
    keys: ["xang", "grab", "taxi", "xe om", "gojek", "be", "bus", "xe buyt", "tram xe", "ve tau", "ve may bay", "ve xe", "di chuyen", "di lai", "gui xe", "phí cau", "phi duong"],
    names: ["di lai", "xang", "giao thong", "transport", "xe"],
  },
  {
    keys: ["tien dien", "hoa don dien", "tien nuoc", "hoa don nuoc", "internet", "wifi", "mang", "tien nha", "thue nha", "dien nuoc"],
    names: ["hoa don", "tien ich", "bill", "nha o", "nha"],
  },
  {
    keys: ["luong", "salary", "thu nhap", "tien luong", "nhan luong"],
    names: ["luong", "salary", "thu nhap"],
  },
  {
    keys: ["thuong", "bonus", "phu cap", "troj cap"],
    names: ["thuong", "bonus"],
  },
  {
    keys: ["mua sam", "mua hang", "shopee", "lazada", "tiki", "quan ao", "giay dep", "do dung", "nuoc hoa", "my pham", "trang suc"],
    names: ["mua sam", "mua", "shopping"],
  },
  {
    keys: ["hoc phi", "hoc", "sach", "khoa hoc", "truong", "lop hoc", "truong hoc"],
    names: ["hoc tap", "hoc", "giao duc", "education"],
  },
  {
    keys: ["thuoc", "benh vien", "kham benh", "bac si", "nha si", "gym", "the duc", "vitamin", "suc khoe"],
    names: ["suc khoe", "y te", "health"],
  },
  {
    keys: ["phim", "xem phim", "game", "giai tri", "concert", "nhac", "du lich", "vacation", "resort", "khach san"],
    names: ["giai tri", "du lich", "entertainment"],
  },
  {
    keys: ["tien mat", "rut tien", "chuyen tien", "nap tien"],
    names: [],
  },
  {
    keys: ["ban hang", "ban", "doanh thu", "thu tu ban"],
    names: ["ban hang", "doanh thu"],
  },
  {
    keys: ["freelance", "lam them", "gia su", "lam part"],
    names: ["lam them", "freelance"],
  },
];

/** Phan loai bang tu dien tu khoa (khong goi AI): tim nhom tu khoa khop roi tim danh muc co ten tuong ung */
export const classifyByKeywords = (text, categories) => {
  const normalized = normalizeText(text);

  for (const group of KEYWORD_DICTIONARY) {
    const matched = group.keys.some((key) => {
      // Dùng word-boundary giả: khớp từ đầu, cuối hoặc sau khoảng trắng
      const pattern = new RegExp(`(^|\\s)${key.replace(/\s+/g, "\\s+")}($|\\s|\\d)`, "i");
      return pattern.test(normalized) || normalized.includes(key);
    });
    if (!matched) continue;

    const found = categories.find((category) => {
      const name = normalizeText(category.name);
      return group.names.some((key) => name.includes(key));
    });
    if (found) return found;
  }

  // Khớp trực tiếp tên danh mục trong text
  return (
    categories.find((category) => normalized.includes(normalizeText(category.name))) ||
    null
  );
};

/** Hoi LLM chon 1 danh muc trong danh sach (chi dung khi quy tac / tu khoa khong doan duoc) */
const classifyWithLlm = async (text, type, categories) => {
  if (!isAiConfigured() || !categories.length) return null;
  const catList = categories.map((c) => `${c.id}:${c.name}`).join(", ");
  const prompt = `Phân loại giao dịch tài chính tiếng Việt sau vào đúng 1 danh mục.
Giao dịch: "${text}"
Loại: ${type === "income" ? "Thu nhập" : "Chi tiêu"}
Danh mục (id:tên): ${catList}
Chỉ trả về JSON: {"categoryId": <số id>, "confidence": <0.0-1.0>, "reason": "<lý do ngắn>"}`;
  try {
    const parsed = await generateJson(prompt);
    const cat = categories.find((c) => c.id === Number(parsed?.categoryId));
    if (!cat) return null;
    return { category: cat, confidence: Number(parsed.confidence) || 0.85, reason: parsed.reason || "" };
  } catch {
    return null;
  }
};

/**
 * Goi y danh muc cho 1 mo ta giao dich. Thu tu: quy tac cua nguoi dung -> tu khoa -> AI.
 * Tra ve danh muc kem nguon goi y (de giao dien hien "theo quy tac" / "AI goi y").
 */
export const classifyTransactionText = async (userId, text, type = inferType(text), { amount = null, walletId = null } = {}) => {
  const categories = await Category.findAll({
    where: { userId, type },
    attributes: ["id", "name", "type", "icon", "color"],
    order: [["sortOrder", "ASC"], ["name", "ASC"]],
    raw: true,
  });

  // 1. quy tac cua nguoi dung (tu dat / tu hoc tu lan sua truoc) - luon thang tu khoa chung va LLM
  const rule = await matchCategoryRule(userId, { description: text, type, amount, walletId });
  const ruleCategory = rule && categories.find((c) => c.id === rule.categoryId);
  if (ruleCategory) {
    return {
      type,
      category: ruleCategory,
      confidence: rule.source === "user" ? 0.97 : 0.9,
      reason: rule.source === "user" ? `Theo quy tắc của bạn: ${ruleCategory.name}` : `Giống lần bạn chọn trước: ${ruleCategory.name}`,
      ruleId: rule.ruleId,
    };
  }

  const keywordCategory = classifyByKeywords(text, categories);

  if (keywordCategory) {
    return {
      type,
      category: keywordCategory,
      confidence: 0.82,
      reason: `Phân loại theo từ khóa: ${keywordCategory.name}`,
    };
  }

  // Fallback: hoi LLM dang cau hinh khi tu khoa khong tim ra
  const llmResult = await classifyWithLlm(text, type, categories);
  if (llmResult) {
    return {
      type,
      category: llmResult.category,
      confidence: llmResult.confidence,
      reason: `AI: ${llmResult.reason}`,
    };
  }

  return {
    type,
    category: categories[0] || null,
    confidence: 0.2,
    reason: "Chưa phân loại được chính xác, chọn danh mục đầu tiên.",
  };
};
