/**
 * So thong bao chua doc (huy hieu tren chuong) + nghe socket: thong bao moi hien toast,
 * "data:changed" tu thiet bi khac / thanh vien vi chung -> phat su kien de cac trang tu tai lai.
 */

import { notifyTransactionsChanged, notifyWalletsChanged } from "@/lib/realtime";
import { create } from "zustand";
import { toast } from "sonner";
import { getSocket } from "@/lib/socket";
import api from "@/lib/axios";

/** Thong bao moi server day qua socket (su kien "notification:new") */
interface NotificationPayload {
  id: number;
  type: string;
  title: string;
  message: string;
  severity: "info" | "warning" | "danger" | "success";
  createdAt: string;
}

/** So thong bao chua doc (hien tren chuong) va cac ham cap nhat */
interface NotificationStore {
  unreadCount: number;
  setUnreadCount: (count: number) => void;
  incrementUnread: () => void;
  fetchUnreadCount: () => Promise<void>;
  listenSocket: () => () => void;
}

export const useNotificationStore = create<NotificationStore>((set) => ({
  unreadCount: 0,

  setUnreadCount: (count) => set({ unreadCount: count }),

  incrementUnread: () => set((s) => ({ unreadCount: s.unreadCount + 1 })),

  fetchUnreadCount: async () => {
    try {
      const res = await api.get("/notifications/unread-count");
      set({ unreadCount: res.data?.data?.unreadCount ?? 0 });
    } catch {
      // ignore
    }
  },

  // Gan su kien socket; tra ham go su kien (goi khi dang xuat / unmount)
  listenSocket: () => {
    const socket = getSocket();
    if (!socket) return () => {};

    const handler = (data: NotificationPayload) => {
      set((s) => ({ unreadCount: s.unreadCount + 1 }));
      // Mau toast theo muc do thong bao
      const toastFn = data.severity === "danger" ? toast.error
        : data.severity === "warning" ? toast.warning
        : data.severity === "success" ? toast.success
        : toast.info;
      toastFn(data.title, { description: data.message });
    };

    // du lieu doi tu thiet bi khac / thanh vien vi chia se -> tai lai phan lien quan
    const onDataChanged = (data: { entity: string; action: string; ids?: number[]; walletIds?: number[] }) => {
      if (data.entity === "transaction") {
        notifyTransactionsChanged({ action: "update", ids: data.ids });
        notifyWalletsChanged({ action: "update", ids: data.walletIds });
      } else {
        notifyWalletsChanged({ action: "update", ids: data.walletIds || data.ids });
      }
    };

    socket.on("notification:new", handler);
    socket.on("data:changed", onDataChanged);
    return () => {
      socket.off("notification:new", handler);
      socket.off("data:changed", onDataChanged);
    };
  },
}));
