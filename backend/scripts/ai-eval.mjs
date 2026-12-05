#!/usr/bin/env node
/**
 * Danh gia AI agent voi LLM THAT dang cau hinh trong .env (Gemini / OpenAI-compatible / Ollama).
 *   DB_NAME=money_manager_eval npm run eval:ai
 *   EVAL_MIN_PASS=0.85 EVAL_ONLY=log-lunch,transfer npm run eval:ai
 * Chi chay tren DB co ten chua "eval"/"test" (script tao nguoi dung + du lieu mau).
 * Ket qua: in tung case + ghi evals/last-report.json; thoat ma 1 neu ty le dat < EVAL_MIN_PASS.
 */
import fs from "node:fs";
import dotenv from "dotenv";

dotenv.config({ quiet: true });

if (!/eval|test/i.test(process.env.DB_NAME || "")) {
  console.error(`DB_NAME="${process.env.DB_NAME || ""}" phải chứa "eval" hoặc "test" (script tạo dữ liệu mẫu).`);
  process.exit(2);
}
process.env.LOG_LEVEL ||= "warn";

const { syncModels, sequelize } = await import("../src/models/index.js");
const { isAiConfigured, getLlmProvider } = await import("../src/ai/llm/index.js");
const { loadEvalCases, runEvalSuite, seedEvalUser } = await import("../src/ai/evals.js");

if (!isAiConfigured()) {
  console.error("Chưa cấu hình AI (GEMINI_API_KEY hoặc AI_PROVIDER=openai + OPENAI_BASE_URL/OPENAI_MODEL).");
  process.exit(2);
}
await syncModels();
// EVAL_ONLY=id1,id2: chi chay mot so case
const only = (process.env.EVAL_ONLY || "").split(",").map((s) => s.trim()).filter(Boolean);
const cases = loadEvalCases().filter((c) => !only.length || only.includes(c.id));
const user = await seedEvalUser();
const provider = getLlmProvider();
console.log(`Model: ${provider.name}/${provider.model} — ${cases.length} case\n`);

const report = await runEvalSuite({
  userId: user.id,
  cases,
  onProgress: (r) =>
    console.log(
      `${r.pass ? "✓" : "✗"} ${r.id.padEnd(20)} ${String(r.ms).padStart(6)}ms  [${r.tools.join(", ") || "-"}]${r.pass ? "" : `  → ${r.failures.join("; ")}`}`
    ),
});
const minPass = Number(process.env.EVAL_MIN_PASS || 0.8);
console.log(`\nĐạt ${report.passed}/${report.total} (${Math.round(report.passRate * 100)}%), ngưỡng ${Math.round(minPass * 100)}%`);
fs.writeFileSync(
  new URL("../evals/last-report.json", import.meta.url),
  JSON.stringify({ provider: provider.name, model: provider.model, at: new Date().toISOString(), ...report }, null, 2)
);
await sequelize.close();
process.exit(report.passRate >= minPass ? 0 : 1);
