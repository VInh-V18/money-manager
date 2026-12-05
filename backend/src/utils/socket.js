/**
 * Socket.IO: day su kien thoi gian thuc (thong bao, du lieu doi, phien bi thu hoi) toi app dang mo.
 * Moi nguoi dung co 1 "phong" rieng `user:<id>`; moi thiet bi dang nhap cua ho deu vao phong do.
 */

import { Server } from "socket.io";
import { verifyAccessToken } from "./jwt.js";
import env from "../config/env.js";
import { logger } from "./logger.js";
import { isSessionActive } from "../services/sessionGuard.js";

let io = null;  // server Socket.IO, tao trong initSocket luc khoi dong

/** Gan Socket.IO vao HTTP server: CORS giong API, bat buoc access token hop le khi ket noi. */
export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        // Chi cho origin frontend da cau hinh (khong co origin = app di dong / cong cu)
        if (!origin || env.ALLOWED_ORIGINS.has(origin)) return callback(null, true);
        return callback(new Error(`Socket CORS blocked: ${origin}`));
      },
      credentials: true,
    },
    transports: ["websocket", "polling"],  // uu tien websocket, mang chan thi lui ve long-polling
  });

  // JWT auth middleware
  io.use((socket, next) => {
    // Token gui qua auth.token (socket.io-client) hoac header Authorization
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
      // Token cu khong co sid (phat hanh truoc khi co phien) -> chap nhan toi khi het han
      if (!payload.sid) return next();
      // Phien da bi dang xuat tu xa thi khong cho ket noi
      return isSessionActive(payload.sid, payload.id)
        .then((active) => (active ? next() : next(new Error("Phiên đăng nhập đã bị đăng xuất"))))
        .catch(() => next(new Error("Không kiểm tra được phiên")));
    } catch {
      return next(new Error("Token không hợp lệ"));
    }
  });

  // Ket noi thanh cong -> vao phong rieng cua nguoi dung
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

/** Lay server Socket.IO (null khi chua khoi dong, vd trong test) */
export const getIo = () => io;

/** Gui 1 su kien toi moi thiet bi dang mo app cua nguoi dung */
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
  // Gop danh sach nguoi nhan, bo trung va gia tri rong
  const unique = [...new Set([].concat(userIds).filter(Boolean).map(Number))];
  for (const userId of unique) io.to(`user:${userId}`).emit("data:changed", payload);
};
