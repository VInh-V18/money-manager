import js from "@eslint/js";
import globals from "globals";

/**
 * ESLint backend: bat loi that (bien khong dung, so sanh sai, await trong vong lap nham...)
 * thay vi ep phong cach. Dinh dang do editor/.editorconfig lo.
 */
export default [
  { ignores: ["node_modules", "coverage", "uploads", "logs"] },
  js.configs.recommended,
  {
    files: ["**/*.{js,mjs}"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      globals: { ...globals.node },
    },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
      "no-console": ["error", { allow: ["warn", "error"] }],
      eqeqeq: ["error", "smart"],
      "no-var": "error",
      "prefer-const": ["error", { destructuring: "all" }],
      "no-return-await": "off",
      "no-throw-literal": "error",
      "no-promise-executor-return": "error",
      "no-self-compare": "error",
      "no-template-curly-in-string": "error",
      "no-unmodified-loop-condition": "error",
      "no-useless-catch": "error",
      "no-useless-escape": "error",
      "require-atomic-updates": "off",
      "object-shorthand": ["error", "properties"],
    },
  },
  {
    files: ["test/**/*.js", "scripts/**/*.{js,mjs}"],
    languageOptions: { globals: { ...globals.node, ...globals.vitest } },
    rules: { "no-console": "off" },
  },
];
