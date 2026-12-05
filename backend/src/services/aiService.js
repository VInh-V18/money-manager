/**
 * Tinh nang AI cho controller / service khac. Trien khai trong src/ai/:
 *   financialContext.js  anh chup tai chinh (so du, thu chi, ngan sach, no...) cho AI va trang AI
 *   classify.js          doan danh muc: quy tac nguoi dung -> tu khoa -> LLM
 *   naturalTransaction.js "an pho 45k hom qua" -> giao dich
 *   receiptOcr.js        doc hoa don bang LLM thi giac
 *   chatSessions.js      tro ly tai chinh (agent) + lich su hoi thoai
 */
export { getFinancialContext, getSpendingTotal } from "../ai/financialContext.js";
export { classifyByKeywords, classifyTransactionText } from "../ai/classify.js";
export { parseNaturalTransaction, createTransactionFromNaturalText } from "../ai/naturalTransaction.js";
export { analyzeThisMonth, suggestSavings, createAiReport, weeklyDigest, detectAnomalies, listChatSessions, getChatSession, deleteChatSession, askFinancialAssistant } from "../ai/chatSessions.js";
export { scanReceiptOcrService } from "../ai/receiptOcr.js";
