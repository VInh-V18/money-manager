import { io, type Socket } from "socket.io-client";
import { BACKEND_URL } from "./env";

let socket: Socket | null = null;

type SessionRevokedHandler = (data: { reason?: string }) => void;
let onSessionRevoked: SessionRevokedHandler | null = null;

/** Server bao phien nay da bi dang xuat tu thiet bi khac (Cai dat -> Thiet bi) */
export const setSessionRevokedHandler = (handler: SessionRevokedHandler | null) => {
  onSessionRevoked = handler;
};

export const connectSocket = (accessToken: string) => {
  // Da co socket (dang ket noi / dang thu lai / da bo cuoc): chi cap nhat token va
  // noi lai. Truoc day tao socket moi khi socket cu chua "connected" -> 2 ket noi
  // song song, moi su kien realtime bi xu ly 2 lan va socket cu khong bao gio dong.
  if (socket) {
    socket.auth = { token: accessToken };
    if (!socket.connected && !socket.active) socket.connect();
    return socket;
  }

  socket = io(BACKEND_URL || window.location.origin, {
    auth: { token: accessToken },
    transports: ["websocket", "polling"],
    // thu lai vo han voi backoff toi da 30s (mat mang lau / server Render ngu dong)
    reconnectionDelay: 2000,
    reconnectionDelayMax: 30_000,
  });
  socket.on("session:revoked", (data: { reason?: string } = {}) => onSessionRevoked?.(data));

  return socket;
};

export const disconnectSocket = () => {
  socket?.disconnect();
  socket = null;
};

export const getSocket = () => socket;
