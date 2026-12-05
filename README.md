# Money Manager

Ứng dụng quản lý chi tiêu cá nhân: web (React/Vite), app Android/iOS (Capacitor) và API Node.js/Express/MySQL.

```text
backend/   API Express 5, Sequelize + MySQL/MariaDB, JWT, Socket.IO, job nền, AI agent
frontend/  React 19, Vite, TypeScript, Tailwind; app di động trong frontend/android, frontend/ios
docs/      KIEN_TRUC.md (kiến trúc, quy ước), VAN_HANH.md (vận hành, deploy), MOBILE.md, openapi.json
scripts/   check.sh (kiểm tra như CI), smoke-prod.mjs (kiểm tra production), sao lưu / khôi phục DB
```

Sửa hoặc thêm tính năng: đọc **[docs/KIEN_TRUC.md](docs/KIEN_TRUC.md)** trước (code nằm ở đâu, quy ước, công thức thêm API / bảng / job / trang, các bẫy đã gặp).

## Tính năng chính

- Ví nhiều loại tiền, giao dịch, chuyển tiền, ngân sách, nợ, mục tiêu, chi cố định, mẫu giao dịch, báo cáo (Excel / CSV / PDF), sao lưu JSON.
- Ví chung nhiều người (realtime), nhập sao kê ngân hàng, đối soát ví, gợi ý khoản định kỳ, dự báo dòng tiền, tài sản ròng.
- **Tự phân loại**: quy tắc "mô tả chứa *grab* → Di chuyển"; hệ thống tự học mỗi lần bạn chọn hoặc sửa danh mục.
- **Ngân hàng tự đổ giao dịch** qua webhook SePay / Casso; **VietQR** nhận tiền / thu nợ, chia hoá đơn nhóm và tự gạch nợ.
- **AI agent** (Gemini hoặc API tương thích OpenAI): hỏi đáp trên dữ liệu thật bằng công cụ; nhập bằng câu nói, giọng nói, ảnh hoá đơn. Mọi thao tác ghi tiền chỉ là đề xuất, người dùng bấm *Xác nhận* thì mới ghi.
- **Bot Telegram**: nhắn "cafe 45k" hoặc gửi ảnh hoá đơn, xem số dư, nhận thông báo.
- Bảo mật: 2FA TOTP, passkey, OAuth Google / Facebook / GitHub, phiên có thể thu hồi, tải toàn bộ dữ liệu, xoá tài khoản (7 ngày đổi ý).
- PWA dùng được khi mất mạng, Web Push / FCM, app Android / iOS ([docs/MOBILE.md](docs/MOBILE.md)).

## Chạy ở máy

Cần Node.js 22 và MySQL 8 / MariaDB (hoặc Docker).

### Cách 1: Docker

```bash
cp .env.example .env                                  # cổng, mật khẩu MySQL
cp backend/.env.docker.example backend/.env.docker    # JWT secret, email, AI, OAuth
docker compose up -d --build
```

Mở `http://localhost`. Nginx chuyển `/api` và `/socket.io` sang backend. Quản lý DB bằng Adminer ở `http://localhost:8080`. Xem log: `docker compose logs -f backend`.

### Cách 2: Chạy từng phần (phát triển)

```sql
CREATE DATABASE money_manager CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

```bash
cd backend && npm install && cp .env.example .env    # điền DB_*, JWT_*; xem chú thích trong file
npm run dev                                           # http://localhost:5001, tự tạo bảng + chạy migration

cd frontend && npm install && cp .env.example .env
npm run dev                                           # http://localhost:5173
```

Trên Windows dùng `copy` thay cho `cp`. Ở môi trường dev, tài liệu API (Swagger) có ở `http://localhost:5001/api/docs`. Bản OpenAPI nằm ở `docs/openapi.json`.

### Cấu hình tuỳ chọn

Mọi biến đều có chú thích trong `backend/.env.example`. Các biến hay cần:

- **Email** (OTP, xác thực, báo cáo): Gmail cần [App Password](https://myaccount.google.com/apppasswords), điền `MAIL_USER`, `MAIL_PASS`.
- **AI**: Gemini (mặc định) dùng `GEMINI_API_KEY` ([AI Studio](https://aistudio.google.com)). API tương thích OpenAI (OpenAI, OpenRouter, Ollama chạy local…) dùng:
  ```env
  AI_PROVIDER=openai
  OPENAI_BASE_URL=http://localhost:11434/v1
  OPENAI_MODEL=qwen2.5:7b
  ```
  Model chạy local nên hỗ trợ tool-calling tốt (Qwen2.5 ≥ 7B, Llama 3.1 ≥ 8B). Giới hạn lượt hỏi / ngày đặt bằng `AI_DAILY_MESSAGE_LIMIT`.
- **Redis** (`REDIS_URL`): cache báo cáo dùng chung và hàng đợi job BullMQ. Không có Redis thì job chạy bằng node-cron.
- Telegram, Web Push / FCM, passkey, Sentry, SePay / Casso: xem [docs/VAN_HANH.md](docs/VAN_HANH.md) và [docs/MOBILE.md](docs/MOBILE.md).

## Kiểm tra

```bash
scripts/check.sh              # lint, typecheck, OpenAPI khớp route, test, build: giống CI
scripts/check.sh --fast       # bỏ test cần DB
scripts/check.sh --e2e        # thêm Playwright (backend thật + bản build, kèm kiểm tra trợ năng)
scripts/check.sh --upgrade    # thêm thử nâng cấp DB từ bản origin/main (production)
```

Test backend chạy trên database **riêng** (tên phải chứa `test`, mặc định `money_manager_test`). Mỗi lần chạy, toàn bộ bảng bị xoá và tạo lại:

```bash
cd backend && DB_USER=root DB_PASSWORD=yourpass npm test
```

Bộ test có các kịch bản đồng thời: chuyển tiền ngược chiều A⇄B không deadlock, chi đồng thời không vượt số dư, xoá / khôi phục chỉ hoàn tác 1 lần, idempotency, job chạy chồng. Có cả nâng cấp schema từ bản cũ, webhook gửi đồng thời và đánh giá AI agent.

CI (GitHub Actions) chạy các bước sau:
- Lint, test backend trên MySQL 8.4 (sql_mode như Aiven) và test frontend.
- Thử nâng cấp DB thật từ bản `main`.
- Build Android / iOS.
- E2E Playwright kèm axe.
- CodeQL và Dependabot.

## Deploy

Deploy production: frontend lên Vercel, backend lên Render (`render.yaml`), DB trên Aiven MySQL. Merge vào `main` là tự deploy. Server chạy migration khi khởi động.

Quy trình (sao lưu, kiểm tra, smoke test, quay lại bản cũ): [docs/VAN_HANH.md](docs/VAN_HANH.md) mục 5.

## Bảo mật (tóm tắt)

- **Token:** access token chỉ nằm trong bộ nhớ. Refresh token để trong cookie httpOnly, xoay vòng mỗi lần dùng và lưu dạng SHA-256. Token cũ bị dùng lại thì thu hồi cả phiên.
- **Đăng nhập và OTP:** OTP lưu dạng hash, có giới hạn số lần thử. Đăng nhập sai nhiều lần thì khoá tạm. Không tiết lộ email có tồn tại hay không.
- **Quyền truy cập:** mọi truy vấn được khoá theo người dùng (chống IDOR). Quản trị phân vai trò, mọi thay đổi đều ghi log.
- **File người dùng:** lưu trong DB, chỉ chủ sở hữu tải được, có kiểm tra chữ ký nhị phân ảnh.
- **Header bảo mật:** frontend dùng CSP và HSTS.
- **Giới hạn tần suất:** theo IP và theo người dùng. Webhook đối tác xác thực bằng bí mật riêng.
- **Vận hành:** sao lưu DB hằng ngày (mã hoá, kèm khôi phục thử), log JSON có `requestId`, Sentry tuỳ chọn, `/api/health/ready`.
