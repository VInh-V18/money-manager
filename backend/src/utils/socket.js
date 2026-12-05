import { Server } from "socket.io";
import { verifyAccessToken } from "./jwt.js";
import env from "../config/env.js";
import { logger } from "./logger.js";
import { isSessionActive } from "../services/sessionGuard.js";

let io = null;

export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || env.ALLOWED_ORIGINS.has(origin)) return callback(null, true);
        return callback(new Error(`Socket CORS blocked: ${origin}`));
      },
      credentials: true,
    },
    transports: ["websocket", "polling"],
  });

  // JWT auth middleware
  io.use((socket, next) => {
    const token =
      socket.handshake.auth?.token ||
      socket.handshake.headers?.authorization?.replace("Bearer ", "");
    if (!token) return next(new Error("Chưa xác thực socket"));
    try {
      const payload = verifyAccessToken(token);
      socket.userId = payload.id;
      // data duoc fetchSockets() doc duoc -> ngat dung thiet bi khi phien bi thu hoi
      socket.data.userId = payload.id;
      socket.data.sid = payload.sid ?? null;
      if (!payload.sid) return next();
      return isSessionActive(payload.sid, payload.id)
        .then((active) => (active ? next() : next(new Error("Phiên đăng nhập đã bị đăng xuất"))))
        .catch(() => next(new Error("Không kiểm tra được phiên")));
    } catch {
      return next(new Error("Token không hợp lệ"));
    }
  });

  io.on("connection", (socket) => {
    const room = `user:${socket.userId}`;
    socket.join(room);
    logger.debug(`[Socket] userId=${socket.userId} kết nối (${socket.id})`);

    socket.on("disconnect", (reason) => {
      logger.debug(`[Socket] userId=${socket.userId} ngắt kết nối: ${reason}`);
    });
  });

  logger.info("[Socket] Socket.IO đã khởi động");
  return io;
};

export const getIo = () => io;

export const emitToUser = (userId, event, data) => {
  if (!io) return;
  io.to(`user:${userId}`).emit(event, data);
};

/**
 * Bao cho cac thiet bi/thanh vien dang mo app rang du lieu da doi -> frontend tai lai
 * dung phan can thiet (vd vi chia se: chu vi + thanh vien deu thay ngay).
 * @param {number|number[]} userIds
 * @param {{ entity: "wallet"|"transaction"|"budget"|"member", action: string, ids?: number[], walletIds?: number[] }} payload
 */
export const emitDataChanged = (userIds, payload) => {
  if (!io) return;
  const unique = [...new Set([].concat(userIds).filter(Boolean).map(Number))];
  for (const userId of unique) io.to(`user:${userId}`).emit("data:changed", payload);
};
