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
- `net_worth_snapshot` (23:50): chốt tài sản ròng của tháng cho mỗi người dùng có ví/tài sản (dòng cuối tháng là giá trị chốt).
- `account_purge` (03:20): xoá vĩnh viễn tài khoản đã hết 7 ngày chờ (mọi dữ liệu, trong 1 transaction). Giao dịch người đó ghi hộ trong ví chung của người khác được giữ lại cho chủ sổ.
- `security_cleanup` còn dọn biến động ngân hàng (`bank_events`) cũ hơn 180 ngày.
- `DISABLE_JOBS=true`: instance chỉ phục vụ API, không chạy job nền. Dùng cho bản khôi phục thử hoặc replica.
- Khi deploy, Render gửi SIGTERM. Server ngừng nhận request mới, chờ request đang chạy xong, dừng cron rồi đóng DB và Redis trước khi thoát (tối đa 10 giây).

## 2. Kiểm thử

| Lệnh | Nội dung |
|---|---|
| `cd backend && npm test` | Unit và integration test (MySQL thật, DB có chữ `test`) |
| `cd frontend && npm test` | Vitest + Testing Library: tiện ích, form tiền, store đăng nhập, socket |
| `cd frontend && npm run e2e` | Playwright chạy trên backend thật và bản build production: đăng ký, đăng nhập (có 2FA), tạo ví, giao dịch, báo cáo; kiểm tra trợ năng axe (WCAG 2.1 AA) trên các trang chính, giao diện sáng và tối |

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

## 4. Nền tảng và bảo mật

### Job nền: BullMQ hoặc node-cron
- Đặt `REDIS_URL` (và để `JOB_QUEUE=auto`) thì lịch job được lưu trong Redis và chạy qua BullMQ. Ưu điểm:
  - Nhiều instance vẫn chỉ chạy một lần cho mỗi lịch.
  - Lịch giữ nguyên qua các lần deploy.
  - Email thông báo được đưa vào hàng đợi và tự gửi lại tối đa 5 lần khi SMTP lỗi.
- Không có Redis, hoặc Redis không phản hồi lúc khởi động sau 15 giây, thì tự dùng node-cron.
- Trang Quản trị → Hệ thống hiển thị số job đang chờ và số job lỗi.

### Tài liệu API
- Swagger UI ở `/api/docs`, spec JSON ở `/api/docs/openapi.json`. Mặc định tắt ở production; đặt `API_DOCS=true` để bật.
- Spec được sinh từ route Express và zod schema thật. File `docs/openapi.json` được commit kèm.
- Khi sửa route hoặc schema:
  - Backend: chạy `npm run openapi`.
  - Frontend: chạy `npm run gen:api` để cập nhật kiểu TypeScript. Nếu frontend gửi sai cấu trúc, `tsc` sẽ báo lỗi.
- CI báo lỗi nếu spec hoặc kiểu TypeScript đã cũ.

### Kiểm tra kiểu backend
`npm run typecheck`: các file mở đầu bằng `// @ts-check` được `tsc` kiểm tra theo JSDoc. Hiện gồm:
- tiền, ngày, lỗi
- request context
- bộ nhớ AI
- hàng đợi
- OpenAPI
- passkey
- phiên đăng nhập
- push
- cache báo cáo

Thêm `// @ts-check` cho file mới khi viết.

### Bảo mật
- **Passkey:** tạo trong Cài đặt → Bảo mật đăng nhập. Cấu hình bằng `WEBAUTHN_RP_ID` (tên miền frontend) và `WEBAUTHN_ORIGINS` (mặc định lấy `CLIENT_URLS`). Passkey bắt buộc xác minh người dùng nên không hỏi thêm mã 2FA.
- **Đăng xuất thiết bị:** có hiệu lực ngay, vì access token mang id phiên (`sid`). Socket của thiết bị đó bị ngắt và app về màn đăng nhập. Đổi hoặc đặt lại mật khẩu cũng đăng xuất mọi thiết bị theo cách này.
- **Giới hạn theo người dùng:** `USER_RATE_LIMIT_READ`/`USER_RATE_LIMIT_WRITE` (mặc định 600 đọc / 120 ghi mỗi phút), cộng thêm giới hạn theo IP.
- **CSP và header của frontend:** định nghĩa ở `frontend/securityHeaders.ts`. `vercel.json` và `nginx.conf` phải khớp với file này (test kiểm tra). E2E chạy dưới CSP production và báo lỗi khi có vi phạm.
- **MySQL qua TLS có xác minh chứng chỉ:** đặt `DB_SSL_CA` bằng CA của Aiven (nội dung PEM, base64 hoặc đường dẫn file).

### Hiệu năng
- **Migration 009** tạo mọi index khai báo trong model còn thiếu trên DB thật. Trước đây `CREATE INDEX IF NOT EXISTS` không chạy trên MySQL 8. Index `idx_tx_report_cover` giúp truy vấn báo cáo chỉ đọc index.
- **Cache báo cáo** (dashboard, báo cáo theo khoảng, thống kê, so sánh, dự báo): khoá cache gồm phiên bản dữ liệu của người dùng. Phiên bản tăng sau khi giao dịch, ví, ngân sách… thay đổi và đã commit, nên báo cáo không bao giờ trả số liệu cũ. Có Redis thì cache dùng chung giữa các instance (TTL 5 phút); không có thì cache trong từng instance (TTL 60 giây).
- **Danh sách giao dịch** dùng phân trang cursor (`paginate=cursor`): không dùng OFFSET, chỉ đếm tổng ở trang đầu, tự tải thêm khi cuộn.

### Thông báo đẩy và app điện thoại
Xem [MOBILE.md](./MOBILE.md).

### Tích hợp đối tác (P4)
| Tính năng | Biến môi trường | Ghi chú |
|---|---|---|
| Ngân hàng (SePay / Casso) | `API_PUBLIC_URL` (để URL webhook hiển thị đúng) | Mỗi người dùng tự tạo kết nối trong Cài đặt; URL chứa token 192 bit, chỉ lưu SHA-256. Lộ URL → bấm *Đổi URL*. Webhook trả `{ "success": true }` (SePay) và HTTP 200 (Casso); lỗi tạm thời trả 5xx để đối tác gửi lại, không ghi trùng. |
| Bot Telegram | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `API_PUBLIC_URL`; tuỳ chọn `TELEGRAM_WEBHOOK_SECRET` | Khi khởi động, server tự gọi `setWebhook` + `setMyCommands`. Bot chỉ trả lời chat riêng đã liên kết. |
| Passkey trong app Android | `ANDROID_CERT_SHA256` (cả backend lẫn Vercel) | Xem docs/MOBILE.md |

### Nâng cấp schema
Lúc khởi động server: `sync()` chỉ tạo bảng mới (bảng cũ được tạm ẩn index của model) → chạy migration (thêm cột / sửa dữ liệu bảng cũ) → thêm index còn thiếu. Server chỉ mở cổng (và `/api/health` của Render chỉ xanh) sau khi các bước này xong; nếu lỗi, Render giữ bản đang chạy.
- `test/integration/schema-upgrade.test.js`: đưa DB test về schema bản trước rồi khởi động lại.
- Job CI `upgrade` (`backend/scripts/upgrade-check.mjs`): chạy bản `main` (production) trên MySQL 8.0 trống, tạo dữ liệu qua API của nó, rồi chạy bản mới trên cùng DB và đối chiếu số dư, số giao dịch, migration, đăng nhập, 28 API. Chạy ở máy: `scripts/check.sh --upgrade`.
- CI đặt `sql_mode` ANSI + strict như mặc định của Aiven (`"` là tên cột, `||` là nối chuỗi).

## 5. Quy trình deploy

1. CI xanh trên nhánh sẽ merge (gồm job `upgrade`).
2. Sao lưu DB: Aiven Console → dịch vụ MySQL → **Backups** (hoặc `scripts/db-backup.sh`, xem mục 3).
3. Kiểm tra trước: Render (dịch vụ API) và Aiven (MySQL) đang chạy; `GET <API>/api/health/ready` trả 200.
4. Merge vào `main` → Vercel build frontend, Render build backend (`npm ci --omit=dev`), server chạy migration khi khởi động.
5. Workflow **Production smoke test** tự chạy khi Vercel báo deploy production xong (chạy tay được ở tab Actions): chờ backend chạy đúng commit, kiểm tra DB / migration / API / CORS / frontend / CSP. Cần biến `PROD_APP_URL` = tên miền frontend công khai.
6. Quay lại bản cũ: Render → **Rollback** về deploy trước (dùng bản build cũ, không build lại); Vercel → **Instant Rollback**. Migration chỉ thêm cột (cột NOT NULL đều có giá trị mặc định) nên bản cũ vẫn chạy được trên DB đã nâng cấp.
