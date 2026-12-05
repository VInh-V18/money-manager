/**
 * Xu ly request /api/ai: tro ly AI tai chinh. Phan lon chi chuyen tiep sang src/ai/* va services/aiService.js:
 * chat (thuong va stream SSE), de xuat hanh dong cho nguoi dung xac nhan, ban nhap giao dich tu loi noi / anh,
 * bo nho dai han, phan tich chi tieu.
 */

import env from "../config/env.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { AppError, badRequest } from "../utils/errors.js";
import { draftFromReceipt, draftFromText } from "../ai/drafts.js";
import { addMemory, clearMemories, deleteMemory, listMemories } from "../ai/memory.js";
import { ToolInputError } from "../ai/tools/actionTools.js";
import { logger } from "../utils/logger.js";
import { isAiConfigured } from "../ai/llm/index.js";
import { countUserMessagesToday } from "../ai/agent.js";
import { confirmAction, cancelAction, listActions } from "../ai/actions.js";
import { ok } from "../utils/response.js";
import {
  analyzeThisMonth,
  askFinancialAssistant,
  classifyTransactionText,
  createAiReport,
  createTransactionFromNaturalText,
  getFinancialContext,
  getSpendingTotal,
  suggestSavings,
  weeklyDigest,
  detectAnomalies,
  listChatSessions,
  getChatSession,
  deleteChatSession,
} from "../services/aiService.js";

/** POST /api/ai/chat: Hoi tro ly AI (tra loi mot lan) */
export const chat = asyncHandler(async (req, res) => {
  const { message, mode, sessionId } = req.body;
  const data = await askFinancialAssistant(req.user.id, { message, mode, sessionId });
  return ok(res, data);
});

/**
 * POST /api/ai/chat/stream (khong boc asyncHandler vi tu xu ly loi va tra su kien "error" trong luong).
 * POST /api/ai/chat/stream: Hoi tro ly AI (stream SSE)
 * Chat dang stream (Server-Sent Events). Moi su kien:
 *   event: <type>\ndata: <json>\n\n
 * type: session | text | tool_start | tool_end | action | done | error
 */
export const chatStream = async (req, res) => {
  const { message, mode, sessionId } = req.body;
  // Nguoi dung dong tab / huy -> AbortController dung LLM giua chung (do ton token)
  const controller = new AbortController();
  let finished = false;
  res.on("close", () => {
    if (!finished) controller.abort();
  });

  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  // no-transform: middleware compression bo qua -> khong bi buffer
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no"); // nginx
  res.flushHeaders();

  // Gui 1 su kien SSE: "event: <loai>\ndata: <json>\n\n"
  const send = (event) => {
    if (res.writableEnded) return;
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  };
  // Cu 15s gui 1 dong chu thich SSE de proxy / trinh duyet khong cat ket noi dang cho
  const heartbeat = setInterval(() => !res.writableEnded && res.write(": ping\n\n"), 15000);

  try {
    await askFinancialAssistant(req.user.id, { message, mode, sessionId, onEvent: send, signal: controller.signal });
  } catch (err) {
    if (!controller.signal.aborted) {
      // Loi nghiep vu (het luot, AI chua cau hinh...) gui nguyen thong bao; loi bat ngo ghi log va bao chung chung
      const status = err instanceof AppError ? err.statusCode : 500;
      if (status >= 500) logger.error(`[AI stream] ${err.message}`, { stack: err.stack, userId: req.user.id });
      send({
        type: "error",
        status,
        message: err instanceof AppError ? err.message : "AI gặp lỗi, vui lòng thử lại",
      });
    }
  } finally {
    finished = true;
    clearInterval(heartbeat);
    res.end();
  }
};

/** GET /api/ai/status: Trang thai AI (da cau hinh, model) */
export const status = asyncHandler(async (req, res) => {
  const used = await countUserMessagesToday(req.user.id);
  return ok(res, {
    enabled: isAiConfigured(),
    provider: env.AI_PROVIDER,
    model: env.AI_PROVIDER === "openai" ? env.OPENAI_MODEL : env.GEMINI_MODEL,
    dailyLimit: env.AI_DAILY_MESSAGE_LIMIT,
    usedToday: used,
  });
});

// ===== Hanh dong AI de xuat (can nguoi dung xac nhan) =====
/** GET /api/ai/actions: De xuat AI dang cho xac nhan */
export const listPendingActions = asyncHandler(async (req, res) => {
  const items = await listActions(req.user.id, {
    status: req.query.status,
    sessionId: req.query.sessionId ? Number(req.query.sessionId) : undefined,
  });
  return ok(res, { items });
});

/** POST /api/ai/actions/:id/confirm: Xac nhan de xuat AI (moi ghi du lieu) */
export const confirmPendingAction = asyncHandler(async (req, res) => {
  const action = await confirmAction(req.user.id, Number(req.params.id), { ipAddress: req.ip });
  return ok(res, { action }, "Đã thực hiện");
});

/** POST /api/ai/actions/:id/cancel: Huy de xuat AI */
export const cancelPendingAction = asyncHandler(async (req, res) => {
  const action = await cancelAction(req.user.id, Number(req.params.id));
  return ok(res, { action }, "Đã hủy đề xuất");
});

// ===== Chat Sessions =====
/** GET /api/ai/sessions: Danh sach phien chat */
export const listSessions = asyncHandler(async (req, res) => {
  const data = await listChatSessions(req.user.id, req.query);
  return ok(res, data);
});

/** GET /api/ai/sessions/:id: Noi dung phien chat */
export const getSession = asyncHandler(async (req, res) => {
  const data = await getChatSession(req.user.id, Number(req.params.id));
  return ok(res, data);
});

/** DELETE /api/ai/sessions/:id: Xoa phien chat */
export const deleteSession = asyncHandler(async (req, res) => {
  const data = await deleteChatSession(req.user.id, Number(req.params.id));
  return ok(res, data, "Đã xóa phiên chat");
});

/** GET /api/ai/context: Boi canh tai chinh tom tat */
export const context = asyncHandler(async (req, res) => {
  const data = await getFinancialContext(req.user.id);
  return ok(res, data);
});

/** POST /api/ai/classify: Goi y danh muc cho mo ta */
export const classify = asyncHandler(async (req, res) => {
  const { text, type, amount, walletId } = req.body;
  const data = await classifyTransactionText(req.user.id, text, type, { amount: amount ?? null, walletId: walletId ?? null });
  return ok(res, data);
});

/** POST /api/ai/natural-transaction: Tach cau tu nhien thanh giao dich */
export const naturalTransaction = asyncHandler(async (req, res) => {
  const data = await createTransactionFromNaturalText(req.user.id, req.body.text);
  return ok(res, data, "Đã tạo giao dịch từ chatbot AI");
});

/** GET /api/ai/spending-total: Tong chi trong khoang */
export const spendingTotal = asyncHandler(async (req, res) => {
  const data = await getSpendingTotal(req.user.id, req.query);
  return ok(res, data);
});

/** GET /api/ai/monthly-analysis: Phan tich thang */
export const monthlyAnalysis = asyncHandler(async (req, res) => {
  const data = await analyzeThisMonth(req.user.id);
  return ok(res, data);
});

/** GET /api/ai/savings: Goi y tiet kiem */
export const savings = asyncHandler(async (req, res) => {
  const data = await suggestSavings(req.user.id);
  return ok(res, data);
});

/** GET /api/ai/report: Bao cao AI */
export const report = asyncHandler(async (req, res) => {
  const data = await createAiReport(req.user.id);
  return ok(res, data);
});

/** GET /api/ai/weekly-digest: Tom tat tuan */
export const weekly = asyncHandler(async (req, res) => {
  const data = await weeklyDigest(req.user.id);
  return ok(res, data);
});

/** GET /api/ai/anomaly: Khoan chi bat thuong */
export const anomaly = asyncHandler(async (req, res) => {
  const data = await detectAnomalies(req.user.id);
  return ok(res, data);
});


// ===== Ban nhap giao dich (giong noi / go nhanh / anh hoa don) -> the xac nhan =====
/** Loi do du lieu dau vao cua cong cu AI (ToolInputError) -> 400 thay vi 500 */
const asBadRequest = (err) => {
  if (err instanceof ToolInputError) throw badRequest(err.message);
  throw err;
};

/** POST /api/ai/drafts/text: Cau noi/go nhanh → the nhap giao dich */
export const draftText = asyncHandler(async (req, res) => {
  const data = await draftFromText(req.user.id, req.body.text).catch(asBadRequest);
  return ok(res, data, "Đã soạn giao dịch, hãy kiểm tra và xác nhận");
});

/** POST /api/ai/drafts/receipt: Anh hoa don → the nhap giao dich */
export const draftReceipt = asyncHandler(async (req, res) => {
  if (!req.file) throw badRequest("Vui lòng chọn ảnh hóa đơn");
  const data = await draftFromReceipt(req.user.id, req.file, { walletId: req.body.walletId }).catch(asBadRequest);
  return ok(res, data, "Đã đọc hóa đơn, hãy kiểm tra và xác nhận");
});


// ===== Bo nho AI =====
/** GET /api/ai/memories: Dieu tro ly da ghi nho */
export const getMemories = asyncHandler(async (req, res) => ok(res, { items: await listMemories(req.user.id) }));

/** POST /api/ai/memories: Them dieu can ghi nho */
export const createMemory = asyncHandler(async (req, res) => {
  const memory = await addMemory(req.user.id, { ...req.body, source: "user" });
  return ok(res, { memory }, "Đã thêm vào bộ nhớ AI");
});

/** DELETE /api/ai/memories/:id: Xoa mot muc ghi nho */
export const removeMemory = asyncHandler(async (req, res) => {
  await deleteMemory(req.user.id, Number(req.params.id));
  return ok(res, null, "Đã xóa");
});

/** DELETE /api/ai/memories: Xoa toan bo bo nho AI */
export const removeAllMemories = asyncHandler(async (req, res) => {
  const deleted = await clearMemories(req.user.id);
  return ok(res, { deleted }, "Đã xóa toàn bộ bộ nhớ AI");
});
