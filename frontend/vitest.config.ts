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
    restoreMocks: true,
    coverage: {
      provider: "v8",
      include: ["src/lib/**", "src/stores/**", "src/components/common/**", "src/hooks/**"],
      reporter: ["text-summary", "lcov"],
    },
  },
});
