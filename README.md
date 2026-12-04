# Money Manager

Ứng dụng quản lý chi tiêu cá nhân gồm frontend React/Vite và backend Node.js/Express/MySQL.

## Cấu trúc

```text
money-manager-full/
  backend/   API Express, Sequelize, MySQL, JWT, Nodemailer
  frontend/  React, Vite, TypeScript, Tailwind CSS
```

## Yêu cầu

- Node.js 20+
- npm
- MySQL hoặc MariaDB, có thể dùng XAMPP

## Cài đặt nhanh

1. Tạo database MySQL:

```sql
CREATE DATABASE money_manager CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

2. Cấu hình backend:

```bash
cd backend
npm install
copy .env.example .env
npm run dev
```

Trên macOS/Linux dùng `cp .env.example .env`.

3. Cấu hình frontend:

```bash
cd frontend
npm install
copy .env.example .env
npm run dev
```

Mặc định frontend chạy ở `http://localhost:5173`, backend chạy ở `http://localhost:5001`.

## Biến môi trường quan trọng

- `backend/.env`: chứa database, JWT secret và SMTP. Không commit file này.
- `frontend/.env`: chứa `VITE_API_URL` và `VITE_BACKEND_URL`. Không commit file này.
- `*.env.example`: là file mẫu an toàn để commit lên GitHub.
- `GEMINI_API_KEY`: API key Gemini đặt trong `backend/.env`, dùng cho trang AI Tài chính.

## Email OTP

Chức năng quên mật khẩu gửi OTP qua SMTP thật. Nếu dùng Gmail, tạo App Password rồi điền vào `MAIL_USER` và `MAIL_PASS` trong `backend/.env`.

## AI Tài chính

Trang `/ai` dùng Gemini API để phân tích ví, giao dịch, ngân sách, mục tiêu, nợ và chi cố định của user đang đăng nhập. API key chỉ nằm ở backend:

```env
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash
```

## Lệnh kiểm tra

```bash
cd frontend
npm run lint
npm run build
```

```bash
cd backend
npm run check          # kiểm tra cú pháp toàn bộ src
npm test               # unit + integration test (cần MySQL/MariaDB)
npm run test:coverage  # kèm báo cáo coverage
```

### Chạy test backend

Integration test chạy trên một database **riêng** (tên phải chứa `test`, mặc định
`money_manager_test`) và xoá/tạo lại toàn bộ bảng mỗi lần chạy:

```sql
CREATE DATABASE money_manager_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

```bash
cd backend
DB_USER=root DB_PASSWORD=yourpass npm test
```

Bộ test bao phủ các kịch bản đồng thời quan trọng: chuyển tiền ngược chiều A⇄B
(không deadlock), chi/rút/trả nợ đồng thời (không vượt số dư), xoá/khôi phục giao dịch
đồng thời (chỉ hoàn tác một lần), idempotency key, cron chi cố định chạy chồng.
CI (GitHub Actions) tự chạy toàn bộ test trên MySQL 8.4.

## Nguyên tắc xử lý tiền

- Mọi phép cộng trừ tiền dùng `src/utils/money.js` (quy về cent), không dùng `Number` trực tiếp.
- Mọi thao tác làm thay đổi số dư phải chạy trong `withTransaction()` (`src/utils/dbTransaction.js`)
  và khoá ví qua `lockWallets()` — luôn theo thứ tự id tăng dần để tránh deadlock.
- Socket/email phát sinh trong transaction chỉ được gửi sau khi commit.

## Trước khi đẩy lên GitHub

Kiểm tra không commit các file sau:

- `backend/.env`
- `frontend/.env`
- `node_modules/`
- `frontend/dist/`
- file log `*.log`
- thư mục upload runtime
