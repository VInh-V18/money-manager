# Kiến trúc và quy ước code

Tài liệu cho người sửa / nâng cấp Money Manager: code nằm ở đâu, theo quy ước nào, và các bước chuẩn khi thêm tính năng. Vận hành (deploy, sao lưu, sự cố) xem [VAN_HANH.md](VAN_HANH.md) — quy trình deploy ở mục 5; app di động xem [MOBILE.md](MOBILE.md).

## Tổng quan

```
frontend (React 19 + Vite, Capacitor Android/iOS)  ──HTTPS──>  backend (Express 5, Node 22)
        │  axios + refresh cookie, Socket.IO realtime                │
        │                                                            ├── MySQL / MariaDB (Sequelize 6 + migration Umzug)
        └─ types sinh từ docs/openapi.json                           ├── Redis (tuỳ chọn): cache báo cáo, BullMQ, khoá job
                                                                     └── dịch vụ ngoài: SMTP, Gemini/OpenAI, Telegram, SePay/Casso, FCM/Web Push
```

Một request đi qua: `routes/` (rate limit, `protectedRoute`, `validate(schema)`) → `controllers/` (đọc `req`, gọi service, trả `ok()/created()`) → `services/` (nghiệp vụ, transaction DB) → `models/`.

## Backend (`backend/src`)

| Thư mục | Vai trò |
| --- | --- |
| `routes/` | Khai báo đường dẫn + middleware. Danh sách mount và tag tài liệu ở `API_ROUTES` trong `app.js` |
| `controllers/` | Mỏng: lấy tham số, gọi service, định dạng response. Không viết truy vấn phức tạp ở đây |
| `services/` | Nghiệp vụ. Module lớn tách thư mục con, file cũ giữ làm **facade** (API công khai): `authService.js` → `auth/*`, `exportService.js` → `export/*`, `aiService.js` → `ai/*` |
| `ai/` | Agent AI: `agent.js` (vòng lặp gọi công cụ), `tools/` (công cụ đọc + đề xuất), `llm/` (Gemini / OpenAI-compatible), `actions.js` (thực thi hành động đã xác nhận), các tính năng AI (`classify`, `naturalTransaction`, `receiptOcr`, `financialContext`, `chatSessions`) |
| `jobs/` | `cronJobs.js` = danh sách `JOBS` + lịch; xử lý ở `jobs/handlers/<lĩnh vực>.js`; `jobRunner.js` (khoá, ghi `job_runs`, cảnh báo); `queue.js` (BullMQ khi có Redis) |
| `models/` | `index.js` (đăng ký model), `associations.js` (quan hệ), `schema.js` (đồng bộ schema lúc khởi động) |
| `migrations/` | `NNN-ten.js` với `up`/`down`, chạy tự động khi khởi động |
| `validations/` | Schema zod cho body/query. Cùng schema sinh tài liệu OpenAPI |
| `middlewares/` | `authMiddleware` (JWT + giới hạn theo người dùng), `rateLimiters` (factory), `validateMiddleware`, upload, lỗi |
| `utils/` | Hàm thuần dùng chung: `money` (xu), `date` (giờ ứng dụng), `text` (bỏ dấu, `escapeHtml`), `async` (`sleep`, `withTimeout`), `dbTransaction`, `errors`, `response` |
| `docs/` | Sinh OpenAPI từ route thật + `routeSummaries.js` (mô tả ngắn từng route) |

### Quy ước

- **Lỗi**: ném `badRequest / notFoundError / forbiddenError / conflictError / tooManyRequests` (`utils/errors.js`), message tiếng Việt. `asyncHandler` + `errorMiddleware` trả `{ success: false, message, errors? }`. Không `res.status(...).json(...)` tay trong controller.
  - `401` chỉ dành cho "chưa đăng nhập / token hỏng": frontend gặp 401 sẽ tự refresh token rồi gửi lại. Nhập sai mật khẩu để **xác nhận lại** trên route đã đăng nhập (tắt 2FA, xoá tài khoản...) trả `400`; thiếu xác nhận trả `403`.
- **Response**: `ok(res, data, message?)`, `created(res, data, message?)`.
- **Quyền sở hữu** (chống IDOR) — luôn qua `services/ownershipService.js`:
  - route `/:id` của tài nguyên cá nhân: `findOwnedOrThrow(Model, req.params.id, req.user.id)` (404 / 403);
  - khoá ngoại client gửi lên (`walletId`, `categoryId`): `assertOwnedWallet / assertOwnedCategory / assertOwnedRefs` (400);
  - ví chia sẻ: `sharedWalletService` (`requireWalletEditor`, `getWalletAccess`).
- **Rate limit**: `createRateLimiter({ name, windowMs, limit, key, message })` trong `middlewares/rateLimiters.js`. Webhook đối tác (nhiều khách dùng chung IP) đếm theo token, không theo IP. Mặc định tắt khi `NODE_ENV=test`.
- **Log**: `logger` (winston, có `requestId/userId` tự động). Không `console.log` (ESLint chặn).
- **Comment** trong code viết tiếng Việt không dấu; chuỗi hiển thị cho người dùng có dấu.
  - Mỗi file mở đầu bằng chú thích: file làm gì, dùng ở đâu, luồng chính. Hàm / component / hook có 1 dòng mô tả mục đích; dòng khó hiểu (điều kiện đặc biệt, lý do chọn cách làm) có chú thích riêng. Dòng hiển nhiên (import, return…) không cần.
  - Route: 1 dòng tóm tắt (lấy từ `src/docs/routeSummaries.js`); handler controller: `/** METHOD /api/...: mô tả */`; file test: nhóm kiểm thử + lệnh chạy.
  - Sửa code thì sửa luôn chú thích liên quan; chú thích sai còn hại hơn không có.
  - JSX: giữa các phần tử dùng `{/* ... */}` (`// ...` sẽ hiện thành chữ trên trang). CSS chỉ có `/* ... */`.
- **Ngày giờ**: dùng `utils/date.js` (`today()`, `formatDate()`, `parseDateOnly()`) — tính theo `APP_TIMEZONE`. **Không** dùng `toISOString().slice(0, 10)` cho ngày lịch: đó là UTC, lệch 1 ngày ở múi giờ +7.

### Nguyên tắc tiền và dữ liệu

- Tiền lưu `DECIMAL(18,2)`, cộng trừ bằng **xu** (`toCents / fromCents / addMoney` trong `utils/money.js`), không cộng số thực trực tiếp.
- Mọi thay đổi số dư nằm trong `withTransaction` (tự thử lại khi deadlock) và khoá ví bằng `lockWallets()` theo thứ tự id tăng dần (chống deadlock khi chuyển tiền hai chiều). Ghi `WalletBalanceHistory` cho mỗi biến động.
- Chống tạo trùng: `Idempotency-Key` (giao dịch từ app), `bank:<provider>:<externalId>` (webhook ngân hàng) — unique `(userId, idempotencyKey)`.
- Báo cáo được cache theo phiên bản từng người dùng (`services/reportCache.js`); hook model tự tăng phiên bản khi dữ liệu đổi. Model mới ảnh hưởng số liệu báo cáo phải thêm vào danh sách `affecting` ở đó.
- AI không ghi thẳng dữ liệu: công cụ tạo `AiPendingAction`, người dùng xác nhận (web / Telegram) rồi `ai/actions.js` mới thực thi.

## Frontend (`frontend/src`)

| Thư mục | Vai trò |
| --- | --- |
| `pages/` | Mỗi route 1 trang (lazy load trong `App.tsx`). Trang chỉ bố cục + điều phối; khối lớn tách ra `components/<lĩnh vực>/` |
| `components/ui/` | Thành phần gốc (Radix + Tailwind): `Button`, `Input`, `Select`, `Dialog`... |
| `components/common/` | Dùng chung: `FormField`, `FieldGroup`, `IconPicker`, `ColorPicker`, `CurrencyInput`, `ConfirmDialog`, `EmptyState`, `PageHeader` |
| `components/<lĩnh vực>/` | `settings/*Card`, `transaction/*`, `report/*`, `wallet/*`, `ai/*`... |
| `hooks/` | `useReferenceData` (ví + danh mục), `useSavedFilters`, `useAiChat`, `useOfflineSync` |
| `services/` | Gọi API theo lĩnh vực (axios `lib/axios.ts`) |
| `stores/` | Zustand: phiên đăng nhập, giao diện, thông báo |
| `lib/` | `utils` (định dạng tiền / ngày, `formatCompact`), `notify` (`toastError`), `palettes`, `realtime`, `offlineQueue`, `native` (Capacitor) |
| `types/` | `index.ts` (kiểu dùng trong app), `api.gen.ts` (**sinh tự động**, không sửa tay) |

### Quy ước

- **Form**: react-hook-form + zod. Mỗi ô nhập bọc `FormField` để nhãn gắn với ô (trình đọc màn hình, bấm nhãn focus ô):
  ```tsx
  <FormField label="Tên" error={errors.name?.message}>
    <Input {...register("name")} />
  </FormField>

  <FormField label="Số tiền">
    {(p) => <Controller control={control} name="amount" render={({ field }) => <CurrencyInput {...p} value={field.value} onChange={field.onChange} />} />}
  </FormField>
  ```
  Bảng màu / bộ icon: `FieldGroup` + `ColorPicker` / `IconPicker` với danh sách trong `lib/palettes.ts`.
- **Lỗi API**: `toastError(err, "thông báo dự phòng")` — lấy message tiếng Việt từ backend, kèm mã lỗi khi 5xx.
- **Select**: `ui/select.tsx` đã bỏ qua giá trị rỗng Radix bắn ra; "không chọn" dùng item riêng (`"none"`, `"all"`).
- **Ngày**: `toISODate(date)` (giờ máy người dùng), không `toISOString()`.
- **Biểu đồ**: trục tiền dùng `formatCompact`; khung biểu đồ có `role="img"` + `aria-label` mô tả (như `NetWorthPage`).
- **Realtime**: dữ liệu đổi từ thiết bị khác → `onTransactionsChanged(...)` tải lại ngầm (`{ silent: true }`).
- **Trợ năng**: nút chỉ có icon phải có `aria-label`; nút bật/tắt dùng `aria-pressed`. E2E `e2e/a11y.spec.ts` chạy axe trên các trang chính và form trong hộp thoại.

## Công thức thêm tính năng

### Thêm API mới

1. Schema zod trong `validations/<lĩnh vực>Validation.js`.
2. Service trong `services/` (nghiệp vụ + transaction DB), controller mỏng trong `controllers/`.
3. Route trong `routes/` với `protectedRoute`, `validate(schema)`, limiter nếu tốn tài nguyên. Router mới: thêm vào `API_ROUTES` (`app.js`).
4. Mô tả ngắn vào `docs/routeSummaries.js` (khoá `"METHOD /duong-dan"`), rồi:
   ```bash
   cd backend && npm run openapi        # cập nhật docs/openapi.json
   cd ../frontend && npm run gen:api    # cập nhật src/types/api.gen.ts
   ```
   CI kiểm tra cả hai file khớp với code.
5. Test tích hợp trong `backend/test/integration/` (supertest + DB thật, helper ở `test/helpers/factory.js`).

### Thêm bảng / cột

1. Model trong `models/<Ten>.js`, đăng ký trong `DEFINERS` (`models/index.js`), quan hệ trong `associations.js`.
2. Bảng đã có trên production: viết migration `migrations/NNN-ten.js` (`up` idempotent: kiểm tra cột / index đã có chưa).
3. Index khai báo trong model như bình thường. Lúc khởi động (`models/schema.js`): `sync()` chỉ tạo bảng mới, **không** thêm index cho bảng cũ (cột của index có thể do migration thêm sau) → chạy migration → thêm index còn thiếu. Index đặc biệt (không gắn model) đặt trong `ensureIndexes()`.
4. Kiểm tra nâng cấp thật từ bản production trước khi merge: job CI `upgrade` (hoặc `scripts/check.sh --upgrade`) khởi động bản `main` trên DB trống, tạo dữ liệu qua API của nó, rồi khởi động bản mới trên cùng DB và đối chiếu (`backend/scripts/upgrade-check.mjs`).
5. Ảnh hưởng báo cáo → thêm tên model vào `affecting` trong `services/reportCache.js`.

### Thêm job nền

1. Hàm xử lý trong `jobs/handlers/<lĩnh vực>.js`, **idempotent** (chạy lại không gửi trùng — xem `hasNotificationSince`).
2. Đăng ký trong `JOBS` (`jobs/cronJobs.js`): tên, lịch cron theo `APP_TIMEZONE`, `maxAgeHours` (quá lâu không chạy thành công → cảnh báo "im lặng"), mô tả.
3. Admin chạy tay được ở trang Quản trị; health check báo job im lặng.

### Thêm trang frontend

1. `pages/TenPage.tsx` (default export), lazy import + `<Route>` trong `App.tsx`, mục menu trong `components/layout/Sidebar.tsx`.
2. Gọi API qua `services/`, kiểu từ `types/`; ví / danh mục dùng `useReferenceData`.
3. Thêm đường dẫn vào `PAGES` trong `e2e/a11y.spec.ts`.

## Kiểm tra trước khi đẩy code

```bash
scripts/check.sh            # lint + typecheck + test + build backend và frontend (giống CI)
scripts/check.sh --fast     # bỏ test cần DB
scripts/check.sh --e2e      # thêm Playwright
scripts/check.sh --upgrade  # thêm kiểm tra nâng cấp DB từ bản origin/main (production)
```

CI (`.github/workflows/ci.yml`) chạy: backend (ESLint, `node --check`, typecheck các file `// @ts-check`, OpenAPI khớp route, test trên MySQL 8.4 với sql_mode như Aiven + Redis, `npm audit`), upgrade (nâng cấp DB từ bản `main` lên bản mới trên MySQL 8.0), frontend (ESLint `--max-warnings 0`, kiểu API khớp OpenAPI, Vitest, build), build APK Android, build iOS, E2E Playwright + axe.

## Bẫy đã gặp

| Triệu chứng | Nguyên nhân | Cách tránh |
| --- | --- | --- |
| Server không khởi động sau deploy: `Key column ... doesn't exist` | `sync()` thêm index của model cho bảng cũ trước khi migration thêm cột | Đã xử lý trong `syncModels` (ẩn index bảng cũ khi sync, thêm sau migration); job CI `upgrade` chạy nâng cấp thật từ `main` |
| Câu SQL chạy ở máy nhưng lỗi trên Aiven | Aiven dùng sql_mode ANSI + strict: `"` là tên cột, `\|\|` là nối chuỗi, `ONLY_FULL_GROUP_BY` | Chuỗi trong SQL dùng `'...'`; CI đặt cùng sql_mode |
| Ngày lệch 1 (31/10 thay vì 1/11) | `toISOString()` là UTC, server / người dùng ở +7 | `formatDate()` (backend), `toISODate()` (frontend) |
| `npm ci` lỗi trên Vercel (npm 11) | `overrides` lồng nhau cho cùng gói | Giữ `overrides` phẳng; thử `npm ci --dry-run` với npm 10 và 11 |
| Select bị xoá giá trị / `Number("") = 0` | Radix gọi `onValueChange("")` | Dùng `Select` trong `components/ui/select.tsx` |
| Webhook ngân hàng bị 429 hàng loạt | Giới hạn theo IP, đối tác dùng chung IP | Webhook được loại khỏi limiter IP, đếm theo token |
| Test ALTER ENUM lỗi "Data truncated" trên MySQL strict | Còn dòng mang giá trị sắp bị bỏ | Đổi dữ liệu trước khi thu hẹp ENUM |
| Ví đã tắt / định phí đã tắt vẫn bị tính vào số liệu AI | Truy vấn `raw: true` trả cột BOOLEAN là `0/1`, so `=== false` luôn sai | Đọc cờ từ row thô qua `toBool()` (`utils/flags.js`) |
