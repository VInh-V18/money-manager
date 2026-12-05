import type { CapacitorConfig } from "@capacitor/cli";

/**
 * App Android/iOS boc ban build web (dist). Build app:
 *   VITE_API_URL=https://<api>/api VITE_BACKEND_URL=https://<api> npm run build && npx cap sync android (hoac ios)
 * iOS dung Swift Package Manager (khong CocoaPods) - xem docs/MOBILE.md.
 * Backend can them origin cua WebView vao CLIENT_URLS: https://localhost (Android), capacitor://localhost (iOS).
 */
const config: CapacitorConfig = {
  appId: "vn.moneymanager.app",
  appName: "Money Manager",
  webDir: "dist",
  server: {
    // WebView chay o https://localhost -> secure context (passkey, service worker, clipboard)
    androidScheme: "https",
  },
  plugins: {
    // Cookie refresh token o domain API la cookie ben thu ba voi WebView -> di qua HTTP native
    CapacitorHttp: { enabled: true },
    CapacitorCookies: { enabled: true },
    PushNotifications: { presentationOptions: ["badge", "sound", "alert"] },
  },
};

export default config;
