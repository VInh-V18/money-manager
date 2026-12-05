/**
 * Cau hinh Vitest cho backend: nap bien moi truong test truoc moi file, tao lai schema 1 lan,
 * chay tuan tu tung file (moi file dung chung 1 DB test), do coverage cho src/.
 */

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./test/helpers/setup-env.js"],
    globalSetup: ["./test/helpers/global-setup.js"],
    // Cac file integration dung chung 1 database -> chay tuan tu
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.js"],
      exclude: ["src/docs/**", "src/migrations/**"],
      reporter: ["text-summary", "lcov"],
    },
  },
});
