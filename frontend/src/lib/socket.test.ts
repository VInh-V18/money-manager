/**
 * Kiem thu don vi (Vitest + jsdom): socket client.
 * Chay: cd frontend && npx vitest run src/lib/socket.test.ts
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

type FakeSocket = {
  auth: unknown;
  connected: boolean;
  active: boolean;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  handlers: Record<string, (data?: unknown) => void>;
  on: (event: string, fn: (data?: unknown) => void) => void;
};
const sockets: FakeSocket[] = [];
vi.mock("socket.io-client", () => ({
  io: vi.fn((_url: string, opts: { auth: unknown }) => {
    const s: FakeSocket = {
      auth: opts.auth,
      connected: false,
      active: true,
      connect: vi.fn(),
      disconnect: vi.fn(),
      handlers: {},
      on(event, fn) {
        this.handlers[event] = fn;
      },
    };
    sockets.push(s);
    return s;
  }),
}));

import { connectSocket, disconnectSocket, getSocket, setSessionRevokedHandler } from "./socket";

beforeEach(() => {
  disconnectSocket();
  sockets.length = 0;
});

describe("socket client", () => {
  it("gọi connect nhiều lần khi đang kết nối không tạo socket trùng, chỉ cập nhật token", () => {
    connectSocket("t1");
    connectSocket("t2");
    expect(sockets).toHaveLength(1);
    expect(sockets[0].auth).toEqual({ token: "t2" });
  });

  it("socket đã bỏ cuộc (không active) -> nối lại thay vì tạo mới", () => {
    connectSocket("t1");
    sockets[0].active = false;
    connectSocket("t3");
    expect(sockets).toHaveLength(1);
    expect(sockets[0].connect).toHaveBeenCalled();
  });

  it("disconnect giải phóng socket", () => {
    connectSocket("t1");
    disconnectSocket();
    expect(sockets[0].disconnect).toHaveBeenCalled();
    expect(getSocket()).toBeNull();
  });

  it("server báo session:revoked -> gọi handler đã đăng ký", () => {
    const handler = vi.fn();
    setSessionRevokedHandler(handler);
    connectSocket("t1");
    sockets[0].handlers["session:revoked"]({ reason: "password_changed" });
    expect(handler).toHaveBeenCalledWith({ reason: "password_changed" });
    setSessionRevokedHandler(null);
  });
});
