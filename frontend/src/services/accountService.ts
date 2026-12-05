/**
 * Goi API /api/account: tai toan bo du lieu ca nhan (ZIP), hen xoa / huy xoa tai khoan.
 * Moi ham tra ve phan `data` cua response; sau khi ghi thanh cong thi phat su kien de cac trang khac tai lai (lib/realtime.ts).
 */

import api from "@/lib/axios";

/** Trang thai yeu cau xoa tai khoan: scheduledAt = thoi diem se xoa (null = khong co yeu cau), graceDays = so ngay cho */
export interface DeletionStatus {
  scheduledAt: string | null;
  graceDays: number;
}

export const accountService = {
  /** ZIP toan bo du lieu; ten file lay tu Content-Disposition */
  exportAll: () =>
    api.get("/account/export", { responseType: "blob", timeout: 300_000 }).then((r) => {
      const disposition = String(r.headers["content-disposition"] || "");
      const filename = disposition.match(/filename="([^"]+)"/)?.[1] || "money-manager-du-lieu.zip";
      return { blob: r.data as Blob, filename };
    }),
  // GET /api/account/deletion: Trang thai yeu cau xoa tai khoan
  deletionStatus: () => api.get("/account/deletion").then((r) => r.data.data as DeletionStatus),
  // POST /api/account/deletion: Yeu cau xoa tai khoan (mat khau hoac vua dang nhap lai) — xoa vinh vien sau 7 ngay
  scheduleDeletion: (data: { confirm: string; password?: string }) => api.post("/account/deletion", data).then((r) => r.data.data as DeletionStatus),
  // DELETE /api/account/deletion: Huy yeu cau xoa tai khoan
  cancelDeletion: () => api.delete("/account/deletion").then((r) => r.data.data as DeletionStatus),
};
