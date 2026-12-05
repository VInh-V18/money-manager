/**
 * Goi API /api/feedback: gui va xem gop y / bao loi.
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";
import type { Feedback, PaginatedResult } from "@/types";

export const feedbackService = {
  // GET /api/feedback: Gop y cua toi
  list: (page = 1, limit = 20) =>
    api
      .get("/feedback", { params: { page, limit } })
      .then((r) => r.data.data as PaginatedResult<Feedback>),

  // POST /api/feedback: Gui gop y
  create: (data: Pick<Feedback, "type" | "title" | "message">) =>
    api.post("/feedback", data).then((r) => r.data.data.feedback as Feedback),
};
