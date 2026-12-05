/**
 * Cau hinh Vite (dev server, build production, vite preview cho E2E).
 *  - PWA (vite-plugin-pwa): service worker tu cap nhat, cache API kieu NetworkFirst de mat mang van xem duoc du lieu gan nhat,
 *    them push-sw.js de nhan thong bao day; manifest cho phep "cai app" tren dien thoai / may tinh.
 *  - Alias "@" -> src (import "@/lib/utils").
 *  - Tach thu vien lon thanh chunk rieng (manualChunks) de trinh duyet cache lau va trang dau tai nhanh hon.
 */

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { previewHeaders } from "./securityHeaders";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // Service worker moi tu kich hoat, khong hoi nguoi dung; trang dang mo dung ban moi tu lan tai lai sau
      registerType: "autoUpdate",
      injectRegister: "auto",
      workbox: {
        // Cac file tinh duoc cache san de app mo duoc khi khong co mang
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        // xu ly thong bao day (push / notificationclick)
        importScripts: ["push-sw.js"],
        runtimeCaching: [
          {
            // Chi cache GET: mat mang van xem duoc du lieu gan nhat (vi, danh muc, giao dich).
            // Cache bi xoa khi dang xuat (useAuthStore.signOut).
            urlPattern: ({ url, request }) =>
              request.method === "GET" && /\/api\//.test(url.pathname) && !/\/api\/(auth|files|health)\//.test(url.pathname),
            handler: "NetworkFirst",
            options: {
              cacheName: "api-cache",
              networkTimeoutSeconds: 8,
              expiration: { maxEntries: 120, maxAgeSeconds: 3 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
        // SPA: moi duong dan trang deu tra index.html (React Router xu ly), tru /api
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
      },
      // Thong tin "cai dat app" (ten, mau, icon, phim tat)
      manifest: {
        name: "Money Manager",
        short_name: "Money",
        description: "Quản lý thu chi cá nhân, ví tiền, ngân sách và báo cáo tài chính.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#2563eb",
        orientation: "portrait-primary",
        lang: "vi",
        categories: ["finance", "productivity"],
        // nhan giu icon app da cai (Android / Windows): vao thang man nhap
        shortcuts: [
          { name: "Thêm giao dịch", short_name: "Thêm", url: "/transactions?new=1", icons: [{ src: "/app-icon.svg", sizes: "any" }] },
          { name: "Ghi nhanh bằng giọng nói", short_name: "Nói để ghi", url: "/?quickAdd=voice", icons: [{ src: "/app-icon.svg", sizes: "any" }] },
        ],
        icons: [
          {
            src: "/app-icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any maskable",
          },
        ],
      },
    }),
  ],
  // "@/..." = "src/..." (khop voi "paths" trong tsconfig.app.json)
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 5173,
  },
  // E2E chay tren `vite preview` voi dung CSP production
  preview: {
    headers: previewHeaders(),
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          // React core — cached lâu dài, ít thay đổi
          "vendor-react": ["react", "react-dom", "react-router"],
          // Biểu đồ nặng — chỉ load khi vào trang Reports
          "vendor-charts": ["recharts"],
          // Markdown renderer — chỉ dùng ở AI page
          "vendor-markdown": ["react-markdown"],
          // Radix UI primitives
          "vendor-radix": [
            "@radix-ui/react-avatar",
            "@radix-ui/react-dialog",
            "@radix-ui/react-dropdown-menu",
            "@radix-ui/react-label",
            "@radix-ui/react-popover",
            "@radix-ui/react-select",
            "@radix-ui/react-separator",
            "@radix-ui/react-slot",
            "@radix-ui/react-tabs",
          ],
          // Utilities nhỏ — bundle cùng nhau
          "vendor-utils": ["axios", "zustand", "zod", "date-fns", "sonner", "clsx", "tailwind-merge", "class-variance-authority"],
        },
      },
    },
    // Cảnh báo nếu chunk > 400KB sau khi split
    chunkSizeWarningLimit: 400,
  },
});
