/**
 * Trang thai dang nhap toan app (Zustand): nguoi dung, access token, cac thao tac dang ky / dang nhap (mat khau,
 * 2FA, passkey) / dang xuat, khoi phuc phien khi mo app (refresh cookie) va che do offline.
 */

import { create } from "zustand";
import { toast } from "sonner";
import { authService } from "@/services/authService";
import { getErrorCode, getErrorData } from "@/lib/axios";
import { connectSocket, disconnectSocket, getSocket, setSessionRevokedHandler } from "@/lib/socket";
import { authenticateWithPasskey, passkeyErrorMessage } from "@/lib/passkey";
import { isNetworkError } from "@/lib/offlineQueue";
import type { User } from "@/types";
import { toastError } from "@/lib/notify";

/**
 * Ho so toi thieu (khong email/token) de mo lai app khi dang mat mang: nguoi dung
 * van nhap duoc giao dich (vao hang doi offline) roi tu dong bo khi co mang.
 */
const CACHED_USER_KEY = "mm:lastUser";
/** Luu / xoa ho so toi thieu trong localStorage (khong email, khong token) */
const cacheUser = (user: User | null) => {
  try {
    if (!user) localStorage.removeItem(CACHED_USER_KEY);
    else {
      const { id, username, displayName, role, avatarUrl, baseCurrency } = user;
      localStorage.setItem(CACHED_USER_KEY, JSON.stringify({ id, username, displayName, role, avatarUrl, baseCurrency }));
    }
  } catch {
    /* ignore */
  }
};
/** Doc ho so da luu (null neu chua co / hong) */
const readCachedUser = (): User | null => {
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
};

/** Ket qua tra ve trang dang ky / dang nhap de biet chuyen sang buoc nao (OTP, 2FA...) */
export type SignUpOutcome = { ok: false } | { ok: true; verificationRequired: boolean; email: string };
/** Ket qua dang nhap: thanh cong / can nhap ma 2FA / email chua xac minh / loi (store da hien thong bao) */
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

/** State va cac ham cua store dang nhap */
interface AuthState {
  accessToken: string | null;
  user: User | null;
  loading: boolean;
  initialized: boolean;
  /** dang mo app khi mat mang (chua lam moi phien duoc) */
  offline: boolean;

  setAccessToken: (token: string | null) => void;
  setUser: (user: User | null) => void;
  clearState: () => void;

  signUp: (data: { username: string; email: string; password: string; displayName: string }) => Promise<SignUpOutcome>;
  signIn: (identifier: string, password: string) => Promise<SignInOutcome>;
  verify2FA: (twoFactorToken: string, code: string, useBackup?: boolean) => Promise<boolean>;
  signOut: () => Promise<void>;
  /** Dang nhap bang passkey (khong mat khau, khong buoc 2FA) */
  signInWithPasskey: () => Promise<boolean>;
  /** Phien bi dang xuat tu xa / doi mat khau: xoa trang thai tai cho, khong goi API */
  forceSignOut: (message: string) => void;
  fetchMe: () => Promise<void>;
  initAuth: () => Promise<void>;
  /** co mang tro lai: lam moi phien neu dang o che do offline */
  resumeSession: () => Promise<void>;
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
  offline: false,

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

  // Moi thao tac: bat loading, goi API, thong bao bang toast, tra ket qua cho trang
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
      toastError(error, "Đăng ký không thành công");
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
      set({ user: result.user, accessToken: result.accessToken, offline: false });
      cacheUser(result.user);
      connectSocket(result.accessToken);
      toast.success(`Chào ${result.user.displayName}`);
      return { status: "success" };
    } catch (error) {
      // Email chua xac thuc -> trang dang nhap chuyen sang buoc nhap OTP
      if (getErrorCode(error) === "EMAIL_NOT_VERIFIED") {
        const email = getErrorData<{ email: string }>(error)?.email || identifier;
        toast.info("Email chưa được xác thực. Hãy nhập mã OTP.");
        return { status: "unverified", email };
      }
      toastError(error, "Đăng nhập không thành công");
      return { status: "error" };
    } finally {
      set({ loading: false });
    }
  },

  verify2FA: async (twoFactorToken, code, useBackup = false) => {
    try {
      set({ loading: true });
      const { user, accessToken } = await authService.verify2FA(twoFactorToken, code, useBackup);
      set({ user, accessToken, offline: false });
      cacheUser(user);
      connectSocket(accessToken);
      toast.success(`Chào ${user.displayName}`);
      return true;
    } catch (error) {
      toastError(error, "Mã xác thực không đúng");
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
    cacheUser(null);
    // du lieu API da cache cho che do offline khong duoc o lai sau khi dang xuat
    if (typeof caches !== "undefined") void caches.delete("api-cache").catch(() => undefined);
    toast.success("Đã đăng xuất");
  },

  signInWithPasskey: async () => {
    try {
      set({ loading: true });
      const { user, accessToken } = await authenticateWithPasskey();
      set({ user, accessToken, offline: false });
      cacheUser(user);
      connectSocket(accessToken);
      toast.success(`Chào ${user.displayName}`);
      return true;
    } catch (error) {
      toast.error(passkeyErrorMessage(error, "Đăng nhập bằng passkey không thành công"));
      return false;
    } finally {
      set({ loading: false });
    }
  },

  forceSignOut: (message) => {
    disconnectSocket();
    get().clearState();
    cacheUser(null);
    if (typeof caches !== "undefined") void caches.delete("api-cache").catch(() => undefined);
    // cung 1 id: socket "session:revoked" va phan hoi HTTP cung bao 1 viec -> chi hien 1 thong bao
    toast.warning(message, { id: "force-sign-out" });
  },

  fetchMe: async () => {
    try {
      const user = await authService.fetchMe();
      set({ user, offline: false });
      cacheUser(user);
    } catch (err) {
      if (isNetworkError(err) && get().user) {
        set({ offline: true });
        return;
      }
      set({ user: null, accessToken: null });
    }
  },

  // Mo app / tai lai trang: lay access token moi bang refresh cookie roi tai ho so; mat mang thi vao che do offline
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
      } catch (err) {
        // Mat mang (khong phai het phien): mo app o che do offline voi ho so da luu
        const cached = readCachedUser();
        if (isNetworkError(err) && cached) set({ user: cached, offline: true });
      }
    }
    const { accessToken: token } = get();
    if (token) connectSocket(token);
    set({ initialized: true });
  },

  // Co mang tro lai sau khi mo app offline: lam moi phien va ket noi socket
  resumeSession: async () => {
    if (!get().offline) return;
    try {
      const { accessToken: newToken } = await authService.refresh();
      set({ accessToken: newToken, offline: false });
      await get().fetchMe();
      connectSocket(newToken);
    } catch (err) {
      // phien da het han that su -> ve trang dang nhap
      if (!isNetworkError(err)) set({ user: null, accessToken: null, offline: false });
    }
  },
}));


const REVOKE_MESSAGES: Record<string, string> = {
  password_changed: "Mật khẩu vừa được đổi, hãy đăng nhập lại.",
  password_reset: "Mật khẩu vừa được đặt lại, hãy đăng nhập lại.",
};

// server ngat socket kem "session:revoked" -> ve man dang nhap ngay, khong doi token het han
setSessionRevokedHandler(({ reason }) => {
  useAuthStore.getState().forceSignOut(REVOKE_MESSAGES[reason || ""] || "Thiết bị này đã bị đăng xuất từ xa.");
});
