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

export const chat = asyncHandler(async (req, res) => {
  const { message, mode, sessionId } = req.body;
  const data = await askFinancialAssistant(req.user.id, { message, mode, sessionId });
  return ok(res, data);
});

/**
 * Chat dang stream (Server-Sent Events). Moi su kien:
 *   event: <type>\ndata: <json>\n\n
 * type: session | text | tool_start | tool_end | action | done | error
 */
export const chatStream = async (req, res) => {
  const { message, mode, sessionId } = req.body;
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

  const send = (event) => {
    if (res.writableEnded) return;
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  };
  const heartbeat = setInterval(() => !res.writableEnded && res.write(": ping\n\n"), 15000);

  try {
    await askFinancialAssistant(req.user.id, { message, mode, sessionId, onEvent: send, signal: controller.signal });
  } catch (err) {
    if (!controller.signal.aborted) {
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
export const listPendingActions = asyncHandler(async (req, res) => {
  const items = await listActions(req.user.id, {
    status: req.query.status,
    sessionId: req.query.sessionId ? Number(req.query.sessionId) : undefined,
  });
  return ok(res, { items });
});

export const confirmPendingAction = asyncHandler(async (req, res) => {
  const action = await confirmAction(req.user.id, Number(req.params.id), { ipAddress: req.ip });
  return ok(res, { action }, "Đã thực hiện");
});

export const cancelPendingAction = asyncHandler(async (req, res) => {
  const action = await cancelAction(req.user.id, Number(req.params.id));
  return ok(res, { action }, "Đã hủy đề xuất");
});

// ===== Chat Sessions =====
export const listSessions = asyncHandler(async (req, res) => {
  const data = await listChatSessions(req.user.id, req.query);
  return ok(res, data);
});

export const getSession = asyncHandler(async (req, res) => {
  const data = await getChatSession(req.user.id, Number(req.params.id));
  return ok(res, data);
});

export const deleteSession = asyncHandler(async (req, res) => {
  const data = await deleteChatSession(req.user.id, Number(req.params.id));
  return ok(res, data, "Đã xóa phiên chat");
});

export const context = asyncHandler(async (req, res) => {
  const data = await getFinancialContext(req.user.id);
  return ok(res, data);
});

export const classify = asyncHandler(async (req, res) => {
  const { text, type, amount, walletId } = req.body;
  const data = await classifyTransactionText(req.user.id, text, type, { amount: amount ?? null, walletId: walletId ?? null });
  return ok(res, data);
});

export const naturalTransaction = asyncHandler(async (req, res) => {
  const data = await createTransactionFromNaturalText(req.user.id, req.body.text);
  return ok(res, data, "Đã tạo giao dịch từ chatbot AI");
});

export const spendingTotal = asyncHandler(async (req, res) => {
  const data = await getSpendingTotal(req.user.id, req.query);
  return ok(res, data);
});

export const monthlyAnalysis = asyncHandler(async (req, res) => {
  const data = await analyzeThisMonth(req.user.id);
  return ok(res, data);
});

export const savings = asyncHandler(async (req, res) => {
  const data = await suggestSavings(req.user.id);
  return ok(res, data);
});

export const report = asyncHandler(async (req, res) => {
  const data = await createAiReport(req.user.id);
  return ok(res, data);
});

export const weekly = asyncHandler(async (req, res) => {
  const data = await weeklyDigest(req.user.id);
  return ok(res, data);
});

export const anomaly = asyncHandler(async (req, res) => {
  const data = await detectAnomalies(req.user.id);
  return ok(res, data);
});


// ===== Ban nhap giao dich (giong noi / go nhanh / anh hoa don) -> the xac nhan =====
const asBadRequest = (err) => {
  if (err instanceof ToolInputError) throw badRequest(err.message);
  throw err;
};

export const draftText = asyncHandler(async (req, res) => {
  const data = await draftFromText(req.user.id, req.body.text).catch(asBadRequest);
  return ok(res, data, "Đã soạn giao dịch, hãy kiểm tra và xác nhận");
});

export const draftReceipt = asyncHandler(async (req, res) => {
  if (!req.file) throw badRequest("Vui lòng chọn ảnh hóa đơn");
  const data = await draftFromReceipt(req.user.id, req.file, { walletId: req.body.walletId }).catch(asBadRequest);
  return ok(res, data, "Đã đọc hóa đơn, hãy kiểm tra và xác nhận");
});


// ===== Bo nho AI =====
export const getMemories = asyncHandler(async (req, res) => ok(res, { items: await listMemories(req.user.id) }));

export const createMemory = asyncHandler(async (req, res) => {
  const memory = await addMemory(req.user.id, { ...req.body, source: "user" });
  return ok(res, { memory }, "Đã thêm vào bộ nhớ AI");
});

export const removeMemory = asyncHandler(async (req, res) => {
  await deleteMemory(req.user.id, Number(req.params.id));
  return ok(res, null, "Đã xóa");
});

export const removeAllMemories = asyncHandler(async (req, res) => {
  const deleted = await clearMemories(req.user.id);
  return ok(res, { deleted }, "Đã xóa toàn bộ bộ nhớ AI");
});
