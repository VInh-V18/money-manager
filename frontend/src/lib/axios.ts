import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { useAuthStore } from "@/stores/useAuthStore";
import { API_BASE_URL } from "@/lib/env";

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
});

// Gắn access token vào header.
api.interceptors.request.use((config) => {
  const { accessToken } = useAuthStore.getState();
  if (accessToken && config.headers) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

type RetryConfig = InternalAxiosRequestConfig & { _retried?: boolean };

// Shared promise so concurrent 401 responses share a single refresh call
let refreshPromise: Promise<string> | null = null;

api.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetryConfig | undefined;
    if (!originalRequest) return Promise.reject(error);

    const url = originalRequest.url || "";
    if (
      url.includes("/auth/signin") ||
      url.includes("/auth/signup") ||
      url.includes("/auth/refresh") ||
      url.includes("/auth/2fa/verify") ||
      url.includes("/auth/oauth/exchange") ||
      url.includes("/auth/verify-email") ||
      url.includes("/auth/resend-verify-otp") ||
      url.includes("/auth/forgot-password") ||
      url.includes("/auth/verify-reset-otp") ||
      url.includes("/auth/reset-password")
    ) {
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && !originalRequest._retried) {
      originalRequest._retried = true;

      if (!refreshPromise) {
        refreshPromise = api
          .post("/auth/refresh")
          .then((res) => {
            const newToken = res.data?.data?.accessToken;
            if (!newToken) throw new Error("No access token in refresh response");
            useAuthStore.getState().setAccessToken(newToken);
            return newToken as string;
          })
          .finally(() => {
            refreshPromise = null;
          });
      }

      try {
        const newToken = await refreshPromise;
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${newToken}`;
        }
        return api(originalRequest);
      } catch {
        useAuthStore.getState().clearState();
        if (window.location.pathname !== "/signin") {
          const from = encodeURIComponent(window.location.pathname);
          window.location.href = `/signin?from=${from}`;
        }
        // Return pending promise so in-flight requests don't trigger error toasts before redirect
        return new Promise(() => {});
      }
    }

    return Promise.reject(error);
  }
);

/** Ma loi may doc duoc tu backend (vd EMAIL_NOT_VERIFIED) */
export const getErrorCode = (err: unknown): string | undefined =>
  err instanceof AxiosError ? (err.response?.data as { code?: string })?.code : undefined;

export const getErrorData = <T = unknown>(err: unknown): T | undefined =>
  err instanceof AxiosError ? (err.response?.data as { data?: T })?.data : undefined;

export const getErrorMessage = (err: unknown, fallback = "Có lỗi xảy ra"): string => {
  if (err instanceof AxiosError) {
    const data = err.response?.data as { message?: string; errors?: unknown; requestId?: string };
    const message = data?.message || err.message || fallback;
    // loi server: kem ma de nguoi dung gui khi bao loi -> tim dung log/Sentry
    const requestId = data?.requestId || (err.response?.headers?.["x-request-id"] as string | undefined);
    if ((err.response?.status ?? 0) >= 500 && requestId) return `${message} (Mã lỗi: ${requestId.slice(0, 8)})`;
    return message;
  }
  if (err instanceof Error) return err.message;
  return fallback;
};

export default api;
