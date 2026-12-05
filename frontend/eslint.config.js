/**
 * Cau hinh ESLint (flat config) cho toan bo code TypeScript / React cua frontend.
 * Chay: npm run lint (--max-warnings 0: chi 1 canh bao cung tinh la loi, CI do).
 */

import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  // ban build / ban sao web trong app native / bao cao test: khong lint
  { ignores: ["dist", "coverage", "test-results", "playwright-report", "android", "ios", "dev-dist"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      // Quy tac cua React Hooks: goi hook dung cho, khai bao du dependency cho useEffect / useMemo
      ...reactHooks.configs.recommended.rules,
      // File component chi nen export component -> sua code thi Vite giu duoc state khi hot reload
      "react-refresh/only-export-components": [
        "warn",
        { allowConstantExport: true },
      ],
      // Bien / tham so chua dung -> loi; dat ten bat dau bang "_" neu co y bo qua
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  }
);
