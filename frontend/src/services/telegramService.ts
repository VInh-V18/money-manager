/**
 * Goi API /api/telegram: lien ket bot Telegram va cai dat.
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";

/** Trang thai bot Telegram: may chu co bat bot khong, tai khoan da lien ket chua, co nhan thong bao khong */
export interface TelegramStatus {
  enabled: boolean;
  botUsername: string | null;
  linked: boolean;
  username: string | null;
  firstName: string | null;
  notify: boolean;
  linkedAt: string | null;
}

export const telegramService = {
  // GET /api/telegram: Trang thai lien ket bot Telegram
  status: () => api.get("/telegram").then((r) => r.data.data as TelegramStatus),
  // POST /api/telegram/link: Tao deep link t.me (ma dung 1 lan, 10 phut) de lien ket chat
  link: () => api.post("/telegram/link").then((r) => r.data.data as { deepLink: string; expiresAt: string }),
  // PUT /api/telegram: Bat/tat nhan thong bao qua Telegram
  update: (data: { notify: boolean }) => api.put("/telegram", data).then((r) => r.data.data as TelegramStatus),
  // DELETE /api/telegram: Ngat lien ket Telegram
  unlink: () => api.delete("/telegram").then((r) => r.data.data as TelegramStatus),
};
