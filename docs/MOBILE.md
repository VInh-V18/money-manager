# App điện thoại, thông báo đẩy và lối tắt

## 1. PWA (không cần build app)
- Mở web bằng Chrome trên Android, chọn **Cài đặt ứng dụng**. Nhấn giữ icon để mở các lối tắt: **Thêm giao dịch** (`/transactions?new=1`) và **Nói để ghi** (`/?quickAdd=voice`).
- Bật thông báo đẩy tại **Cài đặt → Thông báo → Thông báo đẩy → Bật trên thiết bị này**. iOS chỉ nhận Web Push khi web đã được thêm vào Màn hình chính (iOS 16.4 trở lên).

## 2. App Android (Capacitor)
Mã nguồn native nằm trong `frontend/android`. CI build sẵn APK debug (artifact `money-manager-debug-apk`).

```bash
cd frontend
VITE_API_URL=https://<api>/api VITE_BACKEND_URL=https://<api> npm run build
npx cap sync android
npx cap open android          # mở bằng Android Studio để chạy hoặc ký bản release
```

Phía backend cần cấu hình thêm:
- Thêm `https://localhost` (origin WebView của Android) vào `CLIENT_URLS`. Nếu build iOS, thêm cả `capacitor://localhost`.
- Passkey trong app cần Digital Asset Links giữa app và tên miền. Chưa cấu hình thì người dùng vẫn đăng nhập được bằng mật khẩu hoặc 2FA.

App có sẵn:
- **Widget màn hình chính "Thêm nhanh"** với nút *+ Thêm chi tiêu* và *🎤 Nói*.
- **Lối tắt khi nhấn giữ icon.**
- Cả hai mở deep link `moneymanager://quick-add`. Link có `?voice=1` thì mở chế độ ghi nhanh bằng giọng nói.
- **Nút Back của Android** quay lại trang trước. Ở trang đầu tiên thì bấm Back sẽ thoát app.
- **Nhập bằng giọng nói:** WebView không có Web Speech nên app chuyển sang ô gõ chữ. Người dùng bấm nút micro trên bàn phím (Gboard) để đọc.

## 3. Thông báo đẩy
| Kênh | Cấu hình backend | Ghi chú |
|---|---|---|
| Web Push (trình duyệt, PWA) | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:you@domain` | Tạo khoá: `npx web-push generate-vapid-keys` |
| FCM (app Android) | `FCM_SERVICE_ACCOUNT` = JSON service account Firebase (nội dung, base64 hoặc đường dẫn file) | Đặt thêm `google-services.json` của Firebase vào `frontend/android/app/` rồi build lại app |

Mọi thông báo trong app (ngân sách, hóa đơn đến hạn, dòng tiền, nợ...) đều được đẩy tới các thiết bị đã đăng ký, trừ khi người dùng tắt mục **Gửi tới các thiết bị của tôi**. Thiết bị đã gỡ app hoặc huỷ đăng ký sẽ tự bị xoá khỏi danh sách.
