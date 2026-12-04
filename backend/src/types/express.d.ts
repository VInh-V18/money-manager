// Truong gan them vao request boi middleware cua app (cho tsc khi kiem tra file // @ts-check)
declare global {
  namespace Express {
    interface Request {
      /** requestContextMiddleware: ma request (X-Request-Id) */
      id?: string;
      /** protectedRoute: nguoi dung da xac thuc (model User) */
      user?: { id: number; role: string; email: string; [key: string]: unknown };
      /** protectedRoute: phien dang nhap cua access token (null voi token cu khong co sid) */
      auth?: { sid: number | null };
    }
  }
}

export {};
