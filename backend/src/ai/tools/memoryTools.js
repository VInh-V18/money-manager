/**
 * Bo nho dai han: AI ghi nho / quen thong tin ben vung nguoi dung chia se.
 * Khong lien quan tien -> khong can the xac nhan, nguoi dung xem/xoa duoc trong Cai dat.
 */
import { z } from "zod";
import { AiMemory } from "../../models/index.js";
import { addMemory } from "../memory.js";
import { idArg } from "./helpers.js";

const remember = {
  name: "remember",
  label: "Ghi nhớ",
  description:
    "Lưu 1 điều BỀN VỮNG về người dùng để các cuộc trò chuyện sau dùng lại: mục tiêu tài chính, ngày nhận lương, thói quen chi tiêu, cách họ muốn được tư vấn. CHỈ dùng khi người dùng nói rõ điều đó (hoặc bảo 'nhớ giúp'). Không lưu số dư/giao dịch (lấy được qua công cụ), không lưu mật khẩu/OTP/số thẻ. Viết ngắn, ngôi thứ ba, ví dụ 'Lương về ngày 10 hằng tháng'.",
  parameters: {
    type: "object",
    properties: {
      content: { type: "string", description: "Tối đa 200 ký tự" },
      category: { type: "string", enum: ["preference", "goal", "fact"] },
    },
    required: ["content"],
  },
  schema: z.object({
    content: z.string().trim().min(3).max(200),
    category: z.enum(["preference", "goal", "fact"]).default("fact"),
  }),
  handler: async ({ userId }, { content, category }) => {
    const memory = await addMemory(userId, { content, category, source: "agent" });
    return { saved: true, id: memory.id, content: memory.content, __summary: `Đã ghi nhớ: ${memory.content}` };
  },
};

const forget = {
  name: "forget",
  label: "Quên điều đã nhớ",
  description: "Xóa 1 điều đã ghi nhớ (theo id trong mục 'Điều đã ghi nhớ') khi người dùng bảo quên đi hoặc thông tin đã sai.",
  parameters: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
  schema: z.object({ id: idArg }),
  handler: async ({ userId }, { id }) => {
    const memory = await AiMemory.findOne({ where: { id, userId } });
    if (!memory) return { deleted: false, error: "Không có mục ghi nhớ này" };
    await memory.destroy();
    return { deleted: true, __summary: `Đã quên: ${memory.content}` };
  },
};

export const memoryTools = [remember, forget];
