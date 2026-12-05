/**
 * Danh sach moi tool cua AI agent (doc du lieu, de xuat ghi, bo nho) va bo chay tool: kiem tra tham so bang zod,
 * ep userId cua nguoi dang chat, cat ket qua qua dai, doi loi thanh thong bao AI hieu duoc.
 */

import { ZodError } from "zod";
import { readTools } from "./readTools.js";
import { actionTools, ToolInputError } from "./actionTools.js";
import { memoryTools } from "./memoryTools.js";
import { AppError } from "../../utils/errors.js";
import { logger } from "../../utils/logger.js";

// Tool doc (tra cuu), tool hanh dong (chi tao de xuat cho nguoi dung xac nhan), tool bo nho
export const ALL_TOOLS = [...readTools, ...actionTools, ...memoryTools];
const byName = new Map(ALL_TOOLS.map((t) => [t.name, t]));

/** Dinh nghia gui cho LLM (khong kem handler/schema) */
export const toolDeclarations = () =>
  ALL_TOOLS.map(({ name, description, parameters }) => ({ name, description, parameters }));

/** Ten tieng Viet cua tool (hien "Dang tra cuu ..." tren giao dien) */
export const toolLabel = (name) => byName.get(name)?.label || name;

const MAX_RESULT_CHARS = 14_000;  // ket qua tool toi da ~14.000 ky tu (giu prompt gon, it ton token)

/** Cat bot mang dai nhat cho toi khi JSON du nho */
const shrink = (value) => {
  let json = JSON.stringify(value);
  if (json.length <= MAX_RESULT_CHARS) return value;
  const clone = JSON.parse(json);
  for (let i = 0; i < 20 && json.length > MAX_RESULT_CHARS; i += 1) {
    let longest = null;
    const visit = (obj) => {
      for (const v of Object.values(obj || {})) {
        if (Array.isArray(v)) {
          if (!longest || v.length > longest.length) longest = v;
        } else if (v && typeof v === "object") visit(v);
      }
    };
    visit(clone);
    if (!longest || longest.length <= 1) break;
    longest.splice(Math.ceil(longest.length / 2));
    clone.__truncated = true;
    json = JSON.stringify(clone);
  }
  return clone;
};

/**
 * Chay 1 tool call. KHONG nem loi: loi dau vao duoc tra ve cho model de tu sua.
 * @returns {{ ok, result, action?, summary }}
 */
export const executeToolCall = async (ctx, call) => {
  const tool = byName.get(call.name);
  if (!tool) {
    return { ok: false, result: { error: `Không có công cụ "${call.name}".` }, summary: "Công cụ không tồn tại" };
  }
  try {
    if (call.args?.__invalidJson !== undefined) throw new ToolInputError("Tham số không phải JSON hợp lệ.");
    const args = tool.schema.parse(call.args || {});
    const out = await tool.handler(ctx, args);
    if (out && out.__action) {
      return { ok: true, result: out.result, action: out.__action, summary: out.result.summary };
    }
    // handler co the tra __summary de hien cho nguoi dung (vd "Đã ghi nhớ: ...")
    if (out && typeof out === "object" && !Array.isArray(out) && "__summary" in out) {
      const { __summary: summary, ...rest } = out;
      return { ok: true, result: shrink(rest), summary: summary || tool.label };
    }
    return { ok: true, result: shrink(out), summary: tool.label };
  } catch (err) {
    if (err instanceof ZodError) {
      const msg = err.issues.map((i) => `${i.path.join(".") || "args"}: ${i.message}`).join("; ");
      return { ok: false, result: { error: `Tham số không hợp lệ — ${msg}` }, summary: "Tham số không hợp lệ" };
    }
    if (err instanceof ToolInputError || err instanceof AppError) {
      return { ok: false, result: { error: err.message }, summary: err.message };
    }
    logger.error(`[AI tool ${call.name}] ${err.message}`, { stack: err.stack });
    return { ok: false, result: { error: "Lỗi nội bộ khi chạy công cụ." }, summary: "Lỗi nội bộ" };
  }
};
