/** Hien thi file rieng tu cua nguoi dung (anh dai dien, anh hoa don): tai qua API kem access token roi dung object URL. */

import { useEffect, useState } from "react";
import api from "@/lib/axios";

/**
 * File nguoi dung (avatar, anh hoa don) la file RIENG TU: backend chi tra cho chu so huu
 * kem access token. The <img>/<a> khong gui duoc header Authorization -> tai qua axios
 * thanh blob roi dung object URL.
 */
export const isPrivateAsset = (url?: string | null): url is string =>
  !!url && (url.startsWith("/api/files/") || url.startsWith("/uploads/"));

/** Duong dan file -> duong dan API (file cu /uploads/<ten> di qua /files/legacy/...) */
const toApiPath = (url: string) =>
  url.startsWith("/uploads/") ? `/files/legacy/${encodeURIComponent(url.slice("/uploads/".length))}` : url.replace(/^\/api/, "");

/** Tai file thanh blob, tra object URL (nho revoke khi khong dung de giai phong bo nho) */
export const fetchAssetObjectUrl = async (url: string): Promise<string> => {
  const res = await api.get(toApiPath(url), { responseType: "blob" });
  return URL.createObjectURL(res.data as Blob);
};

/** URL dung duoc cho <img>: anh ngoai (vd avatar Google) giu nguyen, file rieng tu tai qua API */
export function useAssetUrl(url?: string | null): string | undefined {
  const [objectUrl, setObjectUrl] = useState<{ source: string; src: string } | null>(null);

  useEffect(() => {
    if (!isPrivateAsset(url)) return;
    // Component da unmount / url doi truoc khi tai xong -> bo ket qua va giai phong object URL
    let cancelled = false;
    let created: string | null = null;
    fetchAssetObjectUrl(url)
      .then((src) => {
        created = src;
        if (cancelled) URL.revokeObjectURL(src);
        else setObjectUrl({ source: url, src });
      })
      .catch(() => {
        /* anh loi -> hien fallback */
      });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [url]);

  if (!url) return undefined;
  if (!isPrivateAsset(url)) return url;
  return objectUrl?.source === url ? objectUrl.src : undefined;
}

/** Mo file rieng tu o tab moi (mo tab ngay khi bam de khong bi chan popup) */
export const openAsset = async (url: string) => {
  if (!isPrivateAsset(url)) {
    window.open(url, "_blank", "noopener");
    return;
  }
  const win = window.open("", "_blank");
  try {
    const src = await fetchAssetObjectUrl(url);
    if (win) win.location.href = src;
    else window.location.href = src;
    setTimeout(() => URL.revokeObjectURL(src), 60_000);
  } catch (err) {
    win?.close();
    throw err;
  }
};
