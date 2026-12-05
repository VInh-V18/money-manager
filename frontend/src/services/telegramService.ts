import api from "@/lib/axios";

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
  status: () => api.get("/telegram").then((r) => r.data.data as TelegramStatus),
  link: () => api.post("/telegram/link").then((r) => r.data.data as { deepLink: string; expiresAt: string }),
  update: (data: { notify: boolean }) => api.put("/telegram", data).then((r) => r.data.data as TelegramStatus),
  unlink: () => api.delete("/telegram").then((r) => r.data.data as TelegramStatus),
};
