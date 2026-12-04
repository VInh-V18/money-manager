# Vận hành Money Manager

Tài liệu cho người triển khai và trực hệ thống: giám sát, kiểm thử, sao lưu.

## 1. Giám sát

### Log
- Mỗi request có **requestId**.
  - Lấy từ header `X-Request-Id` của nginx/proxy, nếu không có thì tự sinh.
  - Trả về client qua header cùng tên.
  - Mọi dòng log trong request tự gắn `requestId` và `userId`; log của job nền gắn `job`.
- Định dạng log: production mặc định là JSON, mỗi dòng một bản ghi, nên Render, Loki hay Datadog lọc được theo `requestId`. Khi dev, log in dạng dễ đọc.
- Biến môi trường:
  - `LOG_FORMAT`: `json` hoặc `pretty`.
  - `LOG_LEVEL`: mặc định `http` ở production, có ghi access log.
  - `LOG_TO_FILE`: mặc định tắt ở production.
- Lỗi 500 trả cho người dùng kèm `requestId`. Giao diện hiển thị dạng "Mã lỗi: xxxxxxxx", nên khi người dùng báo lỗi chỉ cần tìm mã này trong log.

### Sentry (tuỳ chọn)
- Backend: đặt `SENTRY_DSN`. Release tự lấy từ `RENDER_GIT_COMMIT`. Thông tin nhạy cảm (mật khẩu, token, cookie, OTP) bị lọc trước khi gửi.
- Frontend: đặt `VITE_SENTRY_DSN` lúc build.
- Khi không đặt DSN, SDK không được tải, nên không tốn RAM và không làm bundle nặng thêm.

### Health check
| Endpoint | Ý nghĩa | Dùng cho |
|---|---|---|
| `GET /api/health` | Tiến trình còn sống, không chạm DB | `healthCheckPath` của Render, keep-alive |
| `GET /api/health/ready` | Kiểm tra DB, migration, Redis, job nền. Trả **503** khi DB sập hoặc schema chưa migrate | Uptime monitor (UptimeRobot, Better Stack...) |
| `GET /api/admin/system/health` | Bản chi tiết (độ trễ, lỗi), cần quyền admin | Trang Quản trị → "Tình trạng hệ thống" |

### Job nền
- Mỗi lần chạy được ghi vào bảng `job_runs`: trạng thái `success`, `partial` hoặc `failed`, kèm thời gian và tóm tắt. Bảng giữ 30 ngày.
- Khi job lỗi:
  - Lỗi được ghi log và gửi Sentry.
  - SUPER_ADMIN và ADMIN nhận thông báo trong app.
  - Nếu đặt `ALERT_EMAILS`, cảnh báo được gửi thêm qua email.
  - Mỗi job chỉ cảnh báo tối đa 1 lần mỗi 6 giờ.
- Job "im lặng" (quá lâu không chạy thành công, ví dụ instance ngủ) được đánh dấu trên trang quản trị và trong `/api/health/ready`.
- SUPER_ADMIN có thể bấm **Chạy** để chạy ngay một job.
- `weekly_report` / `monthly_report`: email báo cáo kỳ trước cho người đã bật trong Cài đặt → Thông báo. Gửi sáng thứ Hai / ngày 1; nếu SMTP lỗi, những ngày sau (đến thứ Tư / ngày 5) tự gửi bù, không gửi trùng. Kỳ không có giao dịch thì bỏ qua. Cần `MAIL_USER`, `MAIL_PASS` và `API_PUBLIC_URL` (cho link "Tắt báo cáo"); `REPORT_EMAIL_AI=false` để không gọi AI.
- `DISABLE_JOBS=true`: instance chỉ phục vụ API, không chạy job nền. Dùng cho bản khôi phục thử hoặc replica.
- Khi deploy, Render gửi SIGTERM. Server ngừng nhận request mới, chờ request đang chạy xong, dừng cron rồi đóng DB và Redis trước khi thoát (tối đa 10 giây).

## 2. Kiểm thử

| Lệnh | Nội dung |
|---|---|
| `cd backend && npm test` | Unit và integration test (MySQL thật, DB có chữ `test`) |
| `cd frontend && npm test` | Vitest + Testing Library: tiện ích, form tiền, store đăng nhập, socket |
| `cd frontend && npm run e2e` | Playwright chạy trên backend thật và bản build production: đăng ký, đăng nhập (có 2FA), tạo ví, giao dịch, báo cáo |

Chạy E2E trên máy có sẵn Chrome:
```bash
cd frontend
E2E_DB_USER=root E2E_DB_PASSWORD=... PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome npm run e2e
```
DB E2E mặc định là `money_manager_e2e`. Cấu hình từ chối chạy nếu tên DB không chứa `e2e` hoặc `test`.

CI chạy cả ba bộ kiểm thử trên mỗi lần push. Job E2E dùng MySQL 8.4 và Chromium.

### Đánh giá AI agent (chạy tay, tốn token)
Bộ 18 câu hỏi chuẩn trong `backend/evals/cases.json` chấm: agent có gọi đúng công cụ, đúng tham số (số tiền, ngày), không gọi công cụ ghi khi không cần, không nói "đã chuyển xong" trước khi người dùng xác nhận, và không bị câu lệnh chèn (prompt injection) điều khiển.
```bash
cd backend
DB_NAME=money_manager_eval npm run eval:ai                 # dùng model đang cấu hình trong .env
EVAL_ONLY=log-lunch,transfer EVAL_MIN_PASS=0.9 npm run eval:ai
```
Script tạo người dùng và dữ liệu mẫu nên chỉ chạy trên DB có tên chứa `eval` hoặc `test`. Kết quả ghi vào `backend/evals/last-report.json`; thoát mã 1 nếu tỷ lệ đạt thấp hơn `EVAL_MIN_PASS` (mặc định 0.8). Nên chạy trước khi đổi model, sửa prompt hoặc thêm công cụ.

## 3. Sao lưu và khôi phục

### Tự động (GitHub Actions `db-backup.yml`)
Workflow chạy mỗi ngày lúc 02:30 giờ VN:
1. `mysqldump` (`--single-transaction`, không khoá bảng), nén gzip rồi **mã hoá AES-256** bằng `BACKUP_ENCRYPTION_KEY`.
2. Tải bản sao lên S3 hoặc Cloudflare R2 kèm file `.sha256`, chỉ giữ **14 bản** mới nhất.
3. **Khôi phục thử** bản vừa tạo vào một MySQL tạm, sau đó:
   - `db-verify.sh` kiểm tra đủ bảng, migration và số dư ví khớp lịch sử số dư.
   - Khởi động backend trên bản khôi phục và chờ `/api/health/ready` trả "ok".

Cần đặt các secrets của repo sau. Nếu thiếu, workflow tự bỏ qua mà không báo đỏ.

| Secret | Ví dụ |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Thông tin Aiven |
| `BACKUP_S3_BUCKET` | `money-manager-backups` |
| `BACKUP_S3_ENDPOINT` | R2: `https://<account-id>.r2.cloudflarestorage.com` (để trống nếu dùng AWS S3) |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Key của bucket, chỉ cấp quyền cho bucket này |
| `BACKUP_ENCRYPTION_KEY` | Chuỗi ngẫu nhiên dài. **Lưu thêm ở trình quản lý mật khẩu**: mất key là mất bản sao lưu |

### Khôi phục thủ công
```bash
export BACKUP_S3_BUCKET=... BACKUP_S3_ENDPOINT=... AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=... AWS_DEFAULT_REGION=auto
export BACKUP_ENCRYPTION_KEY=...
export RESTORE_DB_HOST=... RESTORE_DB_USER=... RESTORE_DB_PASSWORD=... RESTORE_DB_NAME=money_manager_restore
scripts/db-restore.sh latest        # hoặc tên file cụ thể
scripts/db-verify.sh
```
Script từ chối ghi đè DB có tên không chứa `restore`, `test`, `staging` hoặc `drill`. Khi cần khôi phục thẳng vào production, đặt `RESTORE_ALLOW_ANY_DB=yes` và nên dừng backend trước.

Có thể sao lưu ra thư mục cục bộ thay vì S3: bỏ trống `BACKUP_S3_BUCKET` và đặt `BACKUP_DIR=./backups`.
