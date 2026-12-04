import { create } from "zustand";
import { toast } from "sonner";
import { authService } from "@/services/authService";
import { getErrorCode, getErrorData, getErrorMessage } from "@/lib/axios";
import { connectSocket, disconnectSocket, getSocket } from "@/lib/socket";
import type { User } from "@/types";

export type SignUpOutcome = { ok: false } | { ok: true; verificationRequired: boolean; email: string };
export type SignInOutcome =
  | { status: "success" }
  | { status: "2fa"; twoFactorToken: string }
  | { status: "unverified"; email: string }
  | { status: "error" };

// Phien ban cu luu access token trong localStorage -> xoa (token chi giu trong bo nho)
try {
  localStorage.removeItem("money-manager-auth");
} catch {
  /* ignore */
}

interface AuthState {
  accessToken: string | null;
  user: User | null;
  loading: boolean;
  initialized: boolean;

  setAccessToken: (token: string | null) => void;
  setUser: (user: User | null) => void;
  clearState: () => void;

  signUp: (data: { username: string; email: string; password: string; displayName: string }) => Promise<SignUpOutcome>;
  signIn: (identifier: string, password: string) => Promise<SignInOutcome>;
  verify2FA: (twoFactorToken: string, code: string, useBackup?: boolean) => Promise<boolean>;
  signOut: () => Promise<void>;
  fetchMe: () => Promise<void>;
  initAuth: () => Promise<void>;
}

/**
 * Access token CHI nam trong bo nho (khong localStorage) -> XSS khong doc lai duoc
 * sau khi tai trang; khi tai lai, initAuth() lay token moi bang refresh cookie httpOnly.
 */
export const useAuthStore = create<AuthState>()((set, get) => ({
  accessToken: null,
  user: null,
  loading: false,
  initialized: false,

  setAccessToken: (accessToken) => {
    set({ accessToken });
    // Keep socket auth in sync so reconnects use the latest token
    if (accessToken) {
      const socket = getSocket();
      if (socket) socket.auth = { token: accessToken };
    }
  },
  setUser: (user) => set({ user }),
  clearState: () => set({ accessToken: null, user: null }),

  signUp: async (data) => {
    try {
      set({ loading: true });
      const result = await authService.signUp(data);
      toast.success(
        result.verificationRequired
          ? "Đăng ký thành công! Hãy nhập mã OTP đã gửi tới email."
          : "Đăng ký thành công! Bạn có thể đăng nhập ngay."
      );
      return { ok: true, verificationRequired: result.verificationRequired, email: result.email };
    } catch (error) {
      toast.error(getErrorMessage(error, "Đăng ký không thành công"));
      return { ok: false };
    } finally {
      set({ loading: false });
    }
  },

  signIn: async (identifier, password) => {
    try {
      set({ loading: true });
      const result = await authService.signIn(identifier, password);
      if (result.requires2FA) return { status: "2fa", twoFactorToken: result.twoFactorToken };
      set({ user: result.user, accessToken: result.accessToken });
      connectSocket(result.accessToken);
      toast.success(`Chào ${result.user.displayName}`);
      return { status: "success" };
    } catch (error) {
      if (getErrorCode(error) === "EMAIL_NOT_VERIFIED") {
        const email = getErrorData<{ email: string }>(error)?.email || identifier;
        toast.info("Email chưa được xác thực. Hãy nhập mã OTP.");
        return { status: "unverified", email };
      }
      toast.error(getErrorMessage(error, "Đăng nhập không thành công"));
      return { status: "error" };
    } finally {
      set({ loading: false });
    }
  },

  verify2FA: async (twoFactorToken, code, useBackup = false) => {
    try {
      set({ loading: true });
      const { user, accessToken } = await authService.verify2FA(twoFactorToken, code, useBackup);
      set({ user, accessToken });
      connectSocket(accessToken);
      toast.success(`Chào ${user.displayName}`);
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, "Mã xác thực không đúng"));
      return false;
    } finally {
      set({ loading: false });
    }
  },

  signOut: async () => {
    try {
      await authService.signOut();
    } catch {
      // ignore
    }
    disconnectSocket();
    get().clearState();
    toast.success("Đã đăng xuất");
  },

  fetchMe: async () => {
    try {
      const user = await authService.fetchMe();
      set({ user });
    } catch {
      set({ user: null, accessToken: null });
    }
  },

  initAuth: async () => {
    const { accessToken } = get();
    if (accessToken) {
      // fetchMe sẽ tự retry qua interceptor nếu token hết hạn
      await get().fetchMe();
    } else {
      // Không có accessToken trong storage nhưng refreshToken cookie có thể còn hợp lệ
      try {
        const { accessToken: newToken } = await authService.refresh();
        set({ accessToken: newToken });
        await get().fetchMe();
      } catch {
        // Không còn session hợp lệ nào — bỏ qua
      }
    }
    const { accessToken: token } = get();
    if (token) connectSocket(token);
    set({ initialized: true });
  },
}));

