/** Tro ly tai chinh: hoi dap qua agent (cong cu doc + de xuat hanh dong) va quan ly phien chat */
import { AiChatMessage, AiChatSession, AiPendingAction } from "../models/index.js";
import { AppError } from "../utils/errors.js";
import { runAgent } from "./agent.js";
import { serializeAction } from "./actions.js";

/** Cac nut "phan tich nhanh" tren trang AI: moi nut la 1 cau hoi soan san gui toi agent */
export const analyzeThisMonth = async (userId) =>
  askFinancialAssistant(userId, {
    mode: "advisor",
    message:
      "Phân tích tháng này thật cụ thể: tổng thu, tổng chi, dòng tiền ròng, danh mục chi nhiều nhất, rủi ro và 5 hành động nên làm.",
  });

export const suggestSavings = async (userId) =>
  askFinancialAssistant(userId, {
    mode: "budget",
    message:
      "Hãy gợi ý cách tiết kiệm thực tế dựa trên dữ liệu của tôi. Ưu tiên khoản có thể cắt giảm ngay trong 7 ngày tới.",
  });

export const createAiReport = async (userId) =>
  askFinancialAssistant(userId, {
    mode: "advisor",
    message:
      "Tạo báo cáo tài chính AI cho tháng này gồm: tóm tắt điều hành, thu/chi, danh mục chi chính, ngân sách, nợ, mục tiêu, rủi ro và kế hoạch hành động.",
  });

export const weeklyDigest = async (userId) =>
  askFinancialAssistant(userId, {
    mode: "advisor",
    message:
      "Tóm tắt 7 ngày qua: tổng chi tiêu, top 3 danh mục tốn nhiều nhất, giao dịch đáng chú ý, so sánh với tuần trước và 3 việc cần làm tuần tới.",
  });

export const detectAnomalies = async (userId) =>
  askFinancialAssistant(userId, {
    mode: "risk",
    message:
      "Phát hiện chi tiêu bất thường trong 30 ngày qua: tìm giao dịch cao bất thường so với trung bình, danh mục đột ngột tăng, chi tiêu lặp lại không cần thiết và cảnh báo tài chính cần xử lý ngay.",
  });

// ---- AI chat: uy quyen cho AI agent (src/ai/agent.js) ----
export const listChatSessions = async (userId, { page = 1, limit = 20 } = {}) => {
  const p = Math.max(1, Number(page) || 1);
  const l = Math.min(50, Math.max(1, Number(limit) || 20));
  const { count, rows } = await AiChatSession.findAndCountAll({
    where: { userId },
    order: [["updatedAt", "DESC"]],
    limit: l,
    offset: (p - 1) * l,
  });
  return { total: count, page: p, items: rows };
};

/** 1 phien chat: toan bo tin nhan + cac de xuat hanh dong trong phien */
export const getChatSession = async (userId, sessionId) => {
  const session = await AiChatSession.findOne({ where: { id: sessionId, userId } });
  if (!session) throw new AppError("Phiên chat không tồn tại", 404);
  const [messages, actions] = await Promise.all([
    AiChatMessage.findAll({ where: { sessionId }, order: [["id", "ASC"]] }),
    AiPendingAction.findAll({ where: { sessionId, userId }, order: [["id", "ASC"]] }),
  ]);
  return { session, messages, actions: actions.map(serializeAction) };
};

/** Xoa phien chat: huy de xuat con cho, xoa tin nhan roi xoa phien */
export const deleteChatSession = async (userId, sessionId) => {
  const session = await AiChatSession.findOne({ where: { id: sessionId, userId } });
  if (!session) throw new AppError("Phiên chat không tồn tại", 404);
  await AiPendingAction.update(
    { status: "cancelled", resolvedAt: new Date() },
    { where: { sessionId, userId, status: "pending" } }
  );
  await AiChatMessage.destroy({ where: { sessionId } });
  await session.destroy();
  return { deleted: true };
};

/** Giu ten ham cu cho cac endpoint san co; ben trong la AI agent co tool-calling */
export const askFinancialAssistant = (userId, { message, mode = "advisor", sessionId = null, onEvent, signal } = {}) =>
  runAgent({ userId, message, mode, sessionId, onEvent, signal });
