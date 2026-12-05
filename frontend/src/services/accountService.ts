import api from "@/lib/axios";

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
  deletionStatus: () => api.get("/account/deletion").then((r) => r.data.data as DeletionStatus),
  scheduleDeletion: (data: { confirm: string; password?: string }) => api.post("/account/deletion", data).then((r) => r.data.data as DeletionStatus),
  cancelDeletion: () => api.delete("/account/deletion").then((r) => r.data.data as DeletionStatus),
};
