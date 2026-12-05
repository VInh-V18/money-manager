# Money Manager

Ứng dụng quản lý chi tiêu cá nhân gồm frontend React/Vite và backend Node.js/Express/MySQL.

## Cấu trúc

```text
money-manager-full/
  backend/   API Express, Sequelize, MySQL, JWT, Nodemailer
  frontend/  React, Vite, TypeScript, Tailwind CSS
  docs/      Kiến trúc, vận hành, app di động, OpenAPI
  scripts/   Kiểm tra trước khi đẩy code, sao lưu / khôi phục DB
```

Sửa hoặc thêm tính năng: đọc **[docs/KIEN_TRUC.md](docs/KIEN_TRUC.md)** (code nằm ở đâu, quy ước, công thức thêm API / bảng / job / trang, các bẫy đã gặp).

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

## Tính năng mới (P4)

- **Quy tắc tự phân loại** (Danh mục): “mô tả chứa *grab* → Di chuyển”, điều kiện số tiền / ví; hệ thống tự học mỗi lần bạn chọn hoặc sửa danh mục. Dùng khi nhập tay, nhập sao kê, nhập nhanh bằng AI, Telegram và giao dịch ngân hàng tự đổ về.
- **Tự ghi giao dịch từ ngân hàng** (Cài đặt): kết nối SePay hoặc Casso bằng URL webhook bí mật; không ghi trùng, khớp với giao dịch đã nhập tay.
- **VietQR + chia hoá đơn** (Nợ): mã QR nhận tiền / thu nợ; chia hoá đơn nhóm thành khoản nợ cho từng người; tiền chuyển về có mã đối soát thì tự gạch nợ.
- **Bot Telegram**: nhắn “cafe 45k” hoặc gửi ảnh hoá đơn để ghi (có nút xác nhận), xem số dư, nhận thông báo.
- **Tài sản ròng**: ví + nhà, xe, vàng, đầu tư… trừ các khoản vay, biểu đồ theo tháng.
- **Quyền riêng tư**: tải toàn bộ dữ liệu (ZIP), xoá tài khoản với 7 ngày để đổi ý.
- **App iOS** (Capacitor) bên cạnh Android; passkey trong app Android. Xem [docs/MOBILE.md](docs/MOBILE.md).

## Email OTP

Chức năng quên mật khẩu gửi OTP qua SMTP thật. Nếu dùng Gmail, tạo App Password rồi điền vào `MAIL_USER` và `MAIL_PASS` trong `backend/.env`.

## AI Tài chính (AI agent)

Trang `/ai` và chatbot nổi dùng một **AI agent có tool-calling**: model không nhận cả cục dữ liệu,
mà tự gọi công cụ để truy vấn đúng thứ cần (mọi truy vấn bị khoá theo `userId` ở server).

| Công cụ | Việc làm |
|---|---|
| `get_financial_overview` | Số dư, thu/chi tháng này & 30 ngày, runway, ngân sách, nợ, mục tiêu |
| `search_transactions` | Tìm giao dịch theo ngày, loại, danh mục, ví, từ khoá, khoảng tiền |
| `summarize_spending` | Tổng hợp theo danh mục / ví / ngày / tháng / thứ trong tuần |
| `compare_periods` | So sánh kỳ này với kỳ trước theo từng danh mục |
| `get_budgets`, `get_goals_and_debts`, `get_upcoming_bills` | Ngân sách, mục tiêu, nợ, khoản sắp đến hạn |
| `forecast_cashflow` | Dự báo số dư N ngày tới, điểm thấp nhất, có âm không |
| `detect_anomalies` | Khoản chi bất thường, danh mục tăng vọt, giao dịch nghi nhập trùng |
| `propose_transaction`, `propose_transfer`, `propose_goal_contribution`, `propose_debt_payment` | **Chỉ tạo đề xuất** — người dùng bấm *Xác nhận* thì server mới ghi |

- Câu trả lời được stream qua SSE (`POST /api/ai/chat/stream`), giao diện hiện bước tool đang chạy.
- Hành động ghi tiền luôn qua thẻ xác nhận (`POST /api/ai/actions/:id/confirm`), hết hạn sau 30 phút,
  bấm nhiều lần chỉ thực thi 1 lần. Prompt-injection trong mô tả giao dịch không thể tự di chuyển tiền.
- Giới hạn lượt hỏi/ngày: `AI_DAILY_MESSAGE_LIMIT` (mặc định 100), số bước tool tối đa: `AI_MAX_STEPS`.

Chọn nhà cung cấp trong `backend/.env`:

```env
# Gemini (mặc định)
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash

# Hoặc bất kỳ API tương thích OpenAI: OpenAI, OpenRouter, Groq, Ollama chạy local...
AI_PROVIDER=openai
OPENAI_BASE_URL=http://localhost:11434/v1
OPENAI_MODEL=qwen2.5:7b
OPENAI_API_KEY=            # bỏ trống với Ollama
```

Với model chạy local, nên dùng model hỗ trợ tool-calling tốt (Qwen2.5 ≥ 7B, Llama 3.1 ≥ 8B).

## Lệnh kiểm tra

```bash
scripts/check.sh       # cùng bộ kiểm tra như CI: lint, typecheck, OpenAPI, test, build (--fast / --e2e)
```

```bash
cd frontend
npm run lint
npm test               # Vitest + Testing Library
npm run build
npm run e2e            # Playwright: backend thật + bản build (xem docs/VAN_HANH.md)
```

```bash
cd backend
npm run lint           # ESLint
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

## Bảo mật & vận hành

- **Đăng nhập 2 bước (TOTP)**: bật trong Cài đặt; áp dụng cả khi đăng nhập Google/Facebook/GitHub. Sai mã 5 lần khóa tài khoản 15 phút; mỗi mã TOTP/backup code chỉ dùng 1 lần.
- **Phiên đăng nhập**: access token chỉ nằm trong bộ nhớ trình duyệt; refresh token (cookie httpOnly) được xoay vòng mỗi lần làm mới và lưu dạng SHA-256. Token cũ bị dùng lại sau 30 giây ân hạn ⇒ thu hồi cả phiên.
- **OTP email**: lưu dạng hash, tối đa 5 lần thử, gửi lại cách nhau ≥ 60 giây, không tiết lộ email có tồn tại hay không.
- **Phân quyền quản trị**: `AUDITOR`/`SUPPORT` chỉ xem; `ADMIN` chỉ quản lý vai trò dưới ADMIN; chỉ `SUPER_ADMIN` cấp quyền quản trị; không tự đổi vai trò; mọi thay đổi ghi log.
- **File người dùng** (avatar, ảnh hóa đơn) lưu trong DB (bảng `stored_files`), chỉ chủ sở hữu tải được qua `/api/files/:id`; kiểm tra chữ ký nhị phân ảnh. Ảnh hóa đơn không gắn giao dịch tự dọn sau 24 giờ.
- **Múi giờ**: mọi phép tính ngày dùng `APP_TIMEZONE` (mặc định `Asia/Ho_Chi_Minh`) bất kể máy chủ chạy UTC.
- **Cron** chạy an toàn khi có nhiều instance (khóa `GET_LOCK` của MySQL) và không gửi thông báo trùng.
- **Email xác thực**: `REQUIRE_EMAIL_VERIFICATION` (mặc định bật khi đã cấu hình SMTP).
- **Giám sát**:
  - Log JSON có `requestId`.
  - Sentry tuỳ chọn.
  - `/api/health/ready` kiểm tra DB, migration, Redis và job nền.
  - Job lỗi được báo cho admin.
- **Sao lưu**: mỗi ngày tự sao lưu và mã hoá lên S3/R2, giữ 14 bản. Sau mỗi lần sao lưu, hệ thống tự khôi phục thử để kiểm tra bản sao lưu dùng được.
- **Webhook đối tác** (SePay/Casso, Telegram): xác thực bằng bí mật riêng (token trong URL chỉ lưu hash; header `secret_token` của Telegram), không tính vào giới hạn theo IP chung.
- **Kiểm tra tự động**: CodeQL (security-extended) trên PR, Dependabot hằng tuần, axe-core (WCAG 2.1 AA) trong E2E.
- Chi tiết vận hành, sao lưu và khôi phục: **[docs/VAN_HANH.md](docs/VAN_HANH.md)**.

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
