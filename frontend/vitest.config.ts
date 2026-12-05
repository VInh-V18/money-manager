import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

// Cau hinh rieng cho unit test (khong nap PWA/tailwind cua vite.config.ts)
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  test: {
    environment: "jsdom",
    globals: false,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    // Moi test tu khoi phuc vi.spyOn ve ban goc -> test khong anh huong lan nhau
    restoreMocks: true,
    // Chi do do phu cho phan logic dung chung (lib, store, hook, component co ban)
    coverage: {
      provider: "v8",
      include: ["src/lib/**", "src/stores/**", "src/components/common/**", "src/hooks/**"],
      reporter: ["text-summary", "lcov"],
    },
  },
});
