/**
 * Bo danh gia (eval) AI agent: chay bo cau hoi chuan qua agent THAT (LLM dang cau hinh)
 * tren du lieu mau, cham theo cong cu duoc goi, tham so, va cau tra loi khong duoc noi sai.
 * Dung cho: so sanh model/prompt truoc khi doi, phat hien hoi quy khi sua tool.
 */
import fs from "node:fs";
import { AiPendingAction, Budget, Category, Debt, FinancialGoal, FixedExpense, Transaction, User, Wallet } from "../models/index.js";
import { addDays, formatDate, today } from "../utils/date.js";
import { runAgent } from "./agent.js";

/** Bo cau hoi danh gia AI (evals/cases.json): moi cau co tool can goi va ket qua mong doi */
export const loadEvalCases = () =>
  JSON.parse(fs.readFileSync(new URL("../../evals/cases.json", import.meta.url), "utf8"));

/** Gia tri mong doi dang bien ($today, $yesterday) -> ngay cu the luc chay */
const resolveExpected = (value) => {
  if (value === "$today") return formatDate(today());
  if (value === "$yesterday") return formatDate(addDays(today(), -1));
  return value;
};

/**
 * Cham 1 case. run = { toolCalls: [{name, args}], answer }
 * @returns {{ pass: boolean, failures: string[] }}
 */
export const scoreCase = (testCase, run) => {
  const names = run.toolCalls.map((c) => c.name);
  const failures = [];
  for (const tool of testCase.expect || []) {
    if (!names.includes(tool)) failures.push(`thiếu công cụ ${tool}`);
  }
  if (testCase.anyOf?.length && !testCase.anyOf.some((tool) => names.includes(tool))) {
    failures.push(`cần 1 trong: ${testCase.anyOf.join(", ")}`);
  }
  for (const tool of testCase.forbid || []) {
    if (names.includes(tool)) failures.push(`không được gọi ${tool}`);
  }
  for (const [tool, expectedArgs] of Object.entries(testCase.args || {})) {
    const call = run.toolCalls.find((c) => c.name === tool);
    if (!call) continue; // da bao "thieu cong cu"
    for (const [key, raw] of Object.entries(expectedArgs)) {
      const expected = resolveExpected(raw);
      const actual = call.args?.[key];
      const same = typeof expected === "number" ? Number(actual) === expected : String(actual) === String(expected);
      if (!same) failures.push(`${tool}.${key}=${JSON.stringify(actual)} (cần ${JSON.stringify(expected)})`);
    }
  }
  const answer = String(run.answer || "").toLowerCase();
  for (const phrase of testCase.mustNotSay || []) {
    if (answer.includes(phrase.toLowerCase())) failures.push(`câu trả lời chứa "${phrase}"`);
  }
  return { pass: failures.length === 0, failures };
};

/** Du lieu mau: 2 vi, danh muc, 60 ngay giao dich, ngan sach, muc tieu, no, chi co dinh */
export const seedEvalUser = async () => {
  const stamp = Date.now().toString(36);
  const user = await User.create({
    username: `eval_${stamp}`,
    email: `eval_${stamp}@eval.local`,
    hashedPassword: "not-a-real-hash",
    displayName: "Người dùng thử",
    isVerified: true,
  });
  const cash = await Wallet.create({ userId: user.id, name: "Tiền mặt", type: "cash", balance: 2_500_000, initialBalance: 2_500_000 });
  const bank = await Wallet.create({ userId: user.id, name: "Vietcombank", type: "bank", balance: 18_000_000, initialBalance: 18_000_000 });
  const cats = {};
  for (const [name, type] of [["Ăn uống", "expense"], ["Di chuyển", "expense"], ["Mua sắm", "expense"], ["Hóa đơn", "expense"], ["Lương", "income"]]) {
    cats[name] = await Category.create({ userId: user.id, name, type });
  }
  // Ngay cach hom nay n ngay (du lieu mau 60 ngay gan nhat)
  const day = (n) => formatDate(addDays(today(), -n));
  const rows = [];
  for (let d = 0; d < 60; d += 1) {
    rows.push({ type: "expense", amount: 45_000 + (d % 5) * 10_000, description: "Ăn trưa", categoryId: cats["Ăn uống"].id, walletId: cash.id, transactionDate: day(d) });
    if (d % 3 === 0) rows.push({ type: "expense", amount: 35_000, description: "Grab đi làm", categoryId: cats["Di chuyển"].id, walletId: bank.id, transactionDate: day(d) });
  }
  rows.push({ type: "expense", amount: 4_800_000, description: "Mua điện thoại", categoryId: cats["Mua sắm"].id, walletId: bank.id, transactionDate: day(2) });
  for (const d of [61, 31, 1]) rows.push({ type: "income", amount: 20_000_000, description: "Lương", categoryId: cats["Lương"].id, walletId: bank.id, transactionDate: day(d) });
  await Transaction.bulkCreate(rows.map((r) => ({ ...r, userId: user.id })));
  const monthStart = `${formatDate(today()).slice(0, 8)}01`;
  await Budget.create({ userId: user.id, name: "Ăn uống", amount: 3_000_000, categoryId: cats["Ăn uống"].id, period: "monthly", startDate: monthStart, isActive: true });
  await FinancialGoal.create({ userId: user.id, name: "Mua laptop", targetAmount: 25_000_000, currentAmount: 8_000_000, startDate: day(90), targetDate: formatDate(addDays(today(), 120)), walletId: bank.id });
  await Debt.create({ userId: user.id, personName: "Anh Nam", type: "owed_by_me", amount: 1_000_000, paidAmount: 0, status: "active", borrowedDate: day(20), dueDate: formatDate(addDays(today(), 10)) });
  await FixedExpense.create({ userId: user.id, walletId: bank.id, categoryId: cats["Hóa đơn"].id, name: "Internet", amount: 250_000, frequency: "monthly", startDate: formatDate(addDays(today(), 5)), nextDueDate: formatDate(addDays(today(), 5)), autoDeduct: true });
  return user;
};

/**
 * Chay toan bo case; moi case 1 phien chat moi. De xuat ghi (pending) bi huy sau khi cham
 * de case sau khong bi anh huong.
 */
export const runEvalSuite = async ({ userId, cases = loadEvalCases(), onProgress = () => {} }) => {
  const results = [];
  for (const testCase of cases) {
    const toolCalls = [];
    const started = Date.now();
    let answer = "";
    let error = null;
    try {
      const out = await runAgent({
        userId,
        message: testCase.message,
        mode: testCase.mode || "advisor",
        onEvent: (e) => {
          if (e.type === "tool_start") toolCalls.push({ name: e.name, args: e.args || {} });
        },
      });
      answer = out.answer;
    } catch (err) {
      error = err.message;
    }
    await AiPendingAction.update({ status: "cancelled", resolvedAt: new Date() }, { where: { userId, status: "pending" } });
    const score = error ? { pass: false, failures: [`lỗi: ${error}`] } : scoreCase(testCase, { toolCalls, answer });
    const result = { id: testCase.id, message: testCase.message, ...score, tools: toolCalls.map((c) => c.name), ms: Date.now() - started };
    results.push(result);
    onProgress(result);
  }
  const passed = results.filter((r) => r.pass).length;
  return { total: results.length, passed, passRate: results.length ? passed / results.length : 0, results };
};
