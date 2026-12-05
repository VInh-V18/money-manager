/**
 * Kiem thu don vi (Vitest + jsdom): useAuthStore, dang xuat tu xa.
 * Chay: cd frontend && npx vitest run src/stores/useAuthStore.test.ts
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
const revoked = vi.hoisted(() => ({ handler: null as null | ((data: { reason?: string }) => void) }));
vi.mock("@/lib/socket", () => ({
  connectSocket: vi.fn(),
  disconnectSocket: vi.fn(),
  getSocket: vi.fn(() => null),
  setSessionRevokedHandler: vi.fn((fn) => {
    revoked.handler = fn;
  }),
}));
vi.mock("@/services/authService", () => ({
  authService: {
    signIn: vi.fn(),
    verify2FA: vi.fn(),
    signOut: vi.fn(),
    refresh: vi.fn(),
    fetchMe: vi.fn(),
  },
}));

import { toast } from "sonner";
import { authService } from "@/services/authService";
import { connectSocket, disconnectSocket } from "@/lib/socket";
import { useAuthStore } from "./useAuthStore";

const user = { id: 7, displayName: "Vinh", email: "v@test.local", role: "USER" };
const mocked = vi.mocked(authService);

beforeEach(() => {
  useAuthStore.setState({ accessToken: null, user: null, loading: false, initialized: false });
  localStorage.clear();
  vi.clearAllMocks();
});

describe("useAuthStore", () => {
  it("đăng nhập thường: lưu token trong bộ nhớ, KHÔNG ghi localStorage, mở socket", async () => {
    mocked.signIn.mockResolvedValue({ user, accessToken: "acc-1" } as never);
    const result = await useAuthStore.getState().signIn("v@test.local", "pw");
    expect(result).toEqual({ status: "success" });
    expect(useAuthStore.getState().accessToken).toBe("acc-1");
    expect(JSON.stringify(localStorage)).not.toContain("acc-1");
    expect(connectSocket).toHaveBeenCalledWith("acc-1");
  });

  it("tài khoản bật 2FA: trả về bước 2FA, chưa có token cho tới khi xác minh", async () => {
    mocked.signIn.mockResolvedValue({ requires2FA: true, twoFactorToken: "chal-1" } as never);
    const step = await useAuthStore.getState().signIn("v@test.local", "pw");
    expect(step).toEqual({ status: "2fa", twoFactorToken: "chal-1" });
    expect(useAuthStore.getState().accessToken).toBeNull();

    mocked.verify2FA.mockResolvedValue({ user, accessToken: "acc-2" } as never);
    expect(await useAuthStore.getState().verify2FA("chal-1", "123456")).toBe(true);
    expect(mocked.verify2FA).toHaveBeenCalledWith("chal-1", "123456", false);
    expect(useAuthStore.getState().user?.id).toBe(7);
  });

  it("sai mã 2FA -> false, giữ trạng thái chưa đăng nhập", async () => {
    mocked.verify2FA.mockRejectedValue(new Error("Mã không đúng"));
    expect(await useAuthStore.getState().verify2FA("chal-1", "000000")).toBe(false);
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it("initAuth khôi phục phiên bằng refresh cookie; refresh hỏng thì vẫn initialized", async () => {
    mocked.refresh.mockResolvedValue({ accessToken: "acc-3" });
    mocked.fetchMe.mockResolvedValue(user as never);
    await useAuthStore.getState().initAuth();
    expect(useAuthStore.getState()).toMatchObject({ accessToken: "acc-3", initialized: true });

    useAuthStore.setState({ accessToken: null, user: null, initialized: false });
    mocked.refresh.mockRejectedValue(new Error("401"));
    await useAuthStore.getState().initAuth();
    expect(useAuthStore.getState()).toMatchObject({ accessToken: null, initialized: true });
  });

  it("đăng xuất xóa trạng thái và ngắt socket kể cả khi API lỗi", async () => {
    useAuthStore.setState({ accessToken: "acc", user: user as never });
    mocked.signOut.mockRejectedValue(new Error("network"));
    await useAuthStore.getState().signOut();
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(disconnectSocket).toHaveBeenCalled();
  });
});

describe("đăng xuất từ xa", () => {
  it("server báo phiên bị thu hồi -> xoá phiên tại chỗ, ngắt socket, báo lý do", () => {
    useAuthStore.setState({ accessToken: "tok", user: user as never });
    localStorage.setItem("mm:lastUser", JSON.stringify(user));
    expect(revoked.handler).toBeTypeOf("function");
    revoked.handler!({ reason: "password_changed" });
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
    expect(disconnectSocket).toHaveBeenCalled();
    expect(localStorage.getItem("mm:lastUser")).toBeNull();
    expect(toast.warning).toHaveBeenCalledWith("Mật khẩu vừa được đổi, hãy đăng nhập lại.", { id: "force-sign-out" });
  });

  it("socket và phản hồi HTTP cùng báo đăng xuất -> dùng chung 1 thông báo (cùng id)", () => {
    vi.mocked(toast.warning).mockClear();
    useAuthStore.setState({ accessToken: "tok", user: user as never });
    revoked.handler!({ reason: "password_changed" });
    useAuthStore.getState().forceSignOut("Đã đổi mật khẩu. Hãy đăng nhập lại bằng mật khẩu mới.");
    const ids = vi.mocked(toast.warning).mock.calls.map((call) => (call[1] as { id?: string } | undefined)?.id);
    expect(ids).toEqual(["force-sign-out", "force-sign-out"]);
  });
});
