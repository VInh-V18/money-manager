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

### Passkey trong app Android
App bật WebAuthn cho WebView (`WebSettingsCompat.setWebAuthenticationSupport(..., WEB_AUTHENTICATION_SUPPORT_FOR_APP)`, cần Android System WebView hỗ trợ). Để passkey dùng được trong app:
1. Lấy vân tay SHA-256 của chứng chỉ ký app: `keytool -list -v -keystore <release.jks>` hoặc Play Console → *App integrity → App signing* (dạng `AB:CD:...`).
2. **Vercel (frontend):** đặt `ANDROID_CERT_SHA256=<vân tay>` (nhiều vân tay cách nhau dấu phẩy, ví dụ bản debug + release). Lúc build, `scripts/well-known.mjs` tự sinh `/.well-known/assetlinks.json` (App Links + `get_login_creds`).
3. **Render (backend):** đặt cùng `ANDROID_CERT_SHA256`. Backend tự chấp nhận origin `android:apk-key-hash:<...>` mà Credential Manager gửi lên. `WEBAUTHN_RP_ID` giữ là tên miền frontend.

Chưa cấu hình thì người dùng vẫn đăng nhập bằng mật khẩu, Google/Facebook/GitHub hoặc 2FA.

## 2b. App iOS (Capacitor, Swift Package Manager)
Mã nguồn native nằm trong `frontend/ios` (không dùng CocoaPods). CI build thử cho Simulator (không ký) để bắt lỗi native sớm.

```bash
cd frontend
VITE_API_URL=https://<api>/api VITE_BACKEND_URL=https://<api> npm run build
npx cap sync ios
npx cap open ios              # Xcode: chọn Team ở Signing & Capabilities rồi Run
```

- Thêm `capacitor://localhost` vào `CLIENT_URLS` của backend.
- Đã khai báo quyền camera / thư viện ảnh (chụp hoá đơn), micro (ghi bằng giọng nói), URL scheme `moneymanager://quick-add`.
- **Thông báo đẩy:** bật capability *Push Notifications* trong Xcode, thêm `GoogleService-Info.plist` (Firebase, cùng project với Android) để nhận qua FCM; backend dùng chung `FCM_SERVICE_ACCOUNT`.
- **Universal Links / passkey (webcredentials):** đặt `IOS_TEAM_ID` (và `IOS_BUNDLE_ID` nếu khác `vn.moneymanager.app`) trên Vercel để sinh `/.well-known/apple-app-site-association`, rồi thêm capability *Associated Domains* với `applinks:<tên miền>` và `webcredentials:<tên miền>`. WKWebView chạy ở `capacitor://localhost` nên passkey trong app iOS chưa dùng được — đăng nhập bằng mật khẩu/OAuth; passkey vẫn chạy trên Safari và PWA.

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
| FCM (app Android / iOS) | `FCM_SERVICE_ACCOUNT` = JSON service account Firebase (nội dung, base64 hoặc đường dẫn file) | Android: đặt `google-services.json` vào `frontend/android/app/`. iOS: `GoogleService-Info.plist` + capability Push Notifications |
| Telegram | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `API_PUBLIC_URL` | Người dùng bấm **Kết nối Telegram** trong Cài đặt; bot tự đăng ký webhook khi khởi động |

Mọi thông báo trong app (ngân sách, hóa đơn đến hạn, dòng tiền, nợ...) đều được đẩy tới các thiết bị đã đăng ký, trừ khi người dùng tắt mục **Gửi tới các thiết bị của tôi**. Thiết bị đã gỡ app hoặc huỷ đăng ký sẽ tự bị xoá khỏi danh sách.
