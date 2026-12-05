/**
 * Kiem thu tich hop (API + MySQL that): Ky bao cao, So lieu va nhan xet, API xem truoc / gui thu / tat bao cao, Job gui bao cao dinh ky.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/email-report.test.js
 */

import { describe, it, expect, afterAll, afterEach, beforeEach } from "vitest";
import { api, createUser, createWallet, createCategory } from "../helpers/factory.js";
import { createScriptedLlm } from "../helpers/fakeLlm.js";
import { setLlmProviderForTesting } from "../../src/ai/llm/index.js";
import { setTransporterForTesting } from "../../src/config/mail.js";
import env from "../../src/config/env.js";
import { sequelize, Budget, FixedExpense, NotificationPreference, Transaction } from "../../src/models/index.js";
import {
  buildReportData,
  buildUnsubscribeUrl,
  isNarrativeGrounded,
  renderReportEmail,
  reportPeriod,
  ruleNarrative,
  writeNarrative,
} from "../../src/services/emailReportService.js";
import { reportEmailJob } from "../../src/jobs/cronJobs.js";
import { signAccessToken } from "../../src/utils/jwt.js";
import { addDays, formatDate, parseDateOnly, today } from "../../src/utils/date.js";

const fakeMailer = () => {
  const sent = [];
  return { sent, sendMail: async (mail) => { sent.push(mail); return { messageId: `fake-${sent.length}` }; } };
};
let mailer;
beforeEach(() => {
  mailer = fakeMailer();
});
afterEach(() => {
  setLlmProviderForTesting(null);
  setTransporterForTesting(null);
  env.REPORT_EMAIL_AI = true;
});
afterAll(() => sequelize.close());

const shift = (dateStr, days) => formatDate(addDays(parseDateOnly(dateStr), days));

/** Nguoi dung co chi tieu tuan truoc + tuan truoc nua, ngan sach, khoan sap den han */
const seedUser = async ({ frequency = "weekly", verified = true } = {}) => {
  const { user, auth } = await createUser({ isVerified: verified });
  const wallet = await createWallet(user.id, { name: "Tiền mặt", balance: 5_000_000 });
  const food = await createCategory(user.id, "expense", { name: "Ăn uống", color: "#ef4444" });
  const transport = await createCategory(user.id, "expense", { name: "Di chuyển", color: "#3b82f6" });
  const salary = await createCategory(user.id, "income", { name: "Lương" });
  const p = reportPeriod("weekly");
  const tx = (type, amount, categoryId, date, description) => ({ userId: user.id, walletId: wallet.id, type, amount, categoryId, transactionDate: date, description });
  await Transaction.bulkCreate([
    tx("income", 10_000_000, salary.id, p.from, "Lương tháng"),
    tx("expense", 300_000, food.id, p.from, "Ăn tối gia đình"),
    tx("expense", 150_000, food.id, shift(p.from, 2), "Cà phê"),
    tx("expense", 50_000, transport.id, shift(p.from, 3), "Grab"),
    tx("expense", 250_000, food.id, p.prevFrom, "Tuần trước"),
  ]);
  await Budget.create({ userId: user.id, name: "Ăn uống", amount: 400_000, categoryId: food.id, period: "monthly", startDate: formatDate(addDays(today(), -60)) });
  await FixedExpense.create({
    userId: user.id, walletId: wallet.id, name: "Internet", amount: 250_000, frequency: "monthly",
    startDate: formatDate(addDays(today(), 3)), nextDueDate: formatDate(addDays(today(), 3)), autoDeduct: false,
  });
  await NotificationPreference.create({ userId: user.id, reportEmailFrequency: frequency });
  return { user, auth, wallet, food, period: p };
};

describe("Kỳ báo cáo", () => {
  it("tuần trước (T2-CN) và tháng trước, kèm kỳ liền trước để so sánh", () => {
    expect(reportPeriod("weekly", "2026-12-07")).toMatchObject({ from: "2026-11-30", to: "2026-12-06", prevFrom: "2026-11-23", prevTo: "2026-11-29" });
    // Chu nhat: tuan hien tai chua xong -> bao cao tuan lien truoc
    expect(reportPeriod("weekly", "2026-12-06")).toMatchObject({ from: "2026-11-23", to: "2026-11-29" });
    expect(reportPeriod("monthly", "2026-01-01")).toMatchObject({ from: "2025-12-01", to: "2025-12-31", prevFrom: "2025-11-01", prevTo: "2025-11-30" });
    expect(reportPeriod("monthly", "2026-03-15")).toMatchObject({ from: "2026-02-01", to: "2026-02-28", label: "tháng 2/2026" });
    expect(() => reportPeriod("daily")).toThrow();
  });
});

describe("Số liệu và nhận xét", () => {
  it("tổng hợp thu chi, so với kỳ trước, tỷ trọng danh mục, chuỗi 7 ngày, ngân sách, khoản sắp đến hạn", async () => {
    const { user } = await seedUser();
    const d = await buildReportData(user.id, "weekly");
    expect(d.summary).toMatchObject({ income: 10_000_000, expense: 500_000, net: 9_500_000, transactionCount: 4 });
    expect(d.previous.expense).toBe(250_000);
    expect(d.change.expense).toBe(100);
    expect(d.change.income).toBeNull();
    expect(d.categories[0]).toMatchObject({ name: "Ăn uống", total: 450_000, share: 90, color: "#ef4444" });
    expect(d.series).toHaveLength(7);
    expect(d.series[0].label.startsWith("T2 ")).toBe(true);
    expect(d.series[0].expense).toBe(300_000);
    expect(d.topTransactions.map((t) => t.amount)).toEqual([300_000, 150_000, 50_000]);
    expect(d.upcoming).toEqual([expect.objectContaining({ label: "Internet", amount: 250_000, kind: "bill" })]);
    expect(d.hasActivity).toBe(true);

    const n = ruleNarrative(d);
    expect(n.headline).toContain("9.500.000đ");
    expect(n.insights.join(" ")).toContain("tăng 100%");
    expect(n.insights.join(" ")).toContain("Ăn uống");
    expect(n.actions.length).toBeGreaterThan(0);
  });

  it("AI viết nhận xét khi số liệu chép đúng; bịa số hoặc sai định dạng thì dùng nhận xét theo quy tắc", async () => {
    const { user } = await seedUser();
    const d = await buildReportData(user.id, "weekly");
    const factsOf = (req) => JSON.parse(req.messages[0].content.slice(req.messages[0].content.indexOf("{")));

    setLlmProviderForTesting(
      createScriptedLlm([
        (req) => {
          const f = factsOf(req);
          return {
            text: JSON.stringify({
              headline: `Tuần này bạn chi ${f.chi}, ${f.chiSoVoiKyTruoc}`,
              insights: [`Ăn uống chiếm ${f.chiTheoDanhMuc[0].tyTrong} tổng chi.`],
              actions: ["Nấu ăn ở nhà 3 bữa tối trong tuần tới."],
            }),
          };
        },
      ])
    );
    const good = await writeNarrative(d);
    expect(good.source).toBe("ai");
    expect(good.headline).toContain("500.000đ");

    setLlmProviderForTesting(
      createScriptedLlm([{ text: JSON.stringify({ headline: "Bạn đã chi 9.999.999đ", insights: ["Chi tăng 37,5%"], actions: ["Tiết kiệm"] }) }])
    );
    const invented = await writeNarrative(d);
    expect(invented.source).toBe("rules");

    setLlmProviderForTesting(createScriptedLlm([{ text: "Xin lỗi, tôi không trả JSON" }]));
    expect((await writeNarrative(d)).source).toBe("rules");

    const llm = createScriptedLlm([{ text: "{}" }]);
    setLlmProviderForTesting(llm);
    env.REPORT_EMAIL_AI = false;
    expect((await writeNarrative(d)).source).toBe("rules");
    expect(llm.calls).toHaveLength(0);
  });

  it("kiểm tra số trong nhận xét: bỏ qua số đếm nhỏ, chặn số không có trong dữ liệu", () => {
    const facts = { chi: "1.250.000đ", tyLe: "12,5%", ky: "tuần 30/11 – 06/12/2026" };
    const n = (headline) => ({ headline, insights: ["Có 3 khoản chi trong 7 ngày"], actions: ["Ngày 06/12 nên xem lại"] });
    expect(isNarrativeGrounded(n("Chi 1.250.000đ, tiết kiệm 12,5% năm 2026"), facts)).toBe(true);
    expect(isNarrativeGrounded(n("Chi 1.300.000đ"), facts)).toBe(false);
    expect(isNarrativeGrounded(n("Tiết kiệm 13,5%"), facts)).toBe(false);
  });

  it("HTML email chặn chèn mã từ tên danh mục / mô tả, màu không hợp lệ bị thay", async () => {
    const { user, wallet } = await seedUser();
    const evil = await createCategory(user.id, "expense", { name: "<script>alert(1)</script>", color: "url(javascript:1)" });
    const p = reportPeriod("weekly");
    await Transaction.create({ userId: user.id, walletId: wallet.id, type: "expense", amount: 900_000, categoryId: evil.id, transactionDate: p.to, description: '"><img src=x onerror=alert(1)>' });
    const d = await buildReportData(user.id, "weekly");
    const email = renderReportEmail(d, { ...ruleNarrative(d), insights: ["<b>AI</b> nói"], source: "ai" }, { unsubscribeUrl: "https://api.example.com/u?token=a&b" });
    expect(email.html).not.toMatch(/<script|<img src=x|<b>AI<\/b>|javascript:/i);
    expect(email.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(email.html).toContain("https://api.example.com/u?token=a&amp;b");
    expect(email.html).toContain("Phần nhận xét do AI viết");
    expect(email.subject).toMatch(/^Báo cáo tuần .*: thu 10\.000\.000đ, chi 1\.400\.000đ$/);
    expect(email.text).toContain("Chi theo danh mục:");
  });
});

describe("API xem trước / gửi thử / tắt báo cáo", () => {
  it("xem trước trả HTML; kỳ sai báo 400", async () => {
    const { auth } = await seedUser();
    const res = await api().get("/api/reports/email/preview?period=weekly").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ hasActivity: true, narrativeSource: "rules" });
    expect(res.body.data.html).toContain("Báo cáo tuần");
    expect((await api().get("/api/reports/email/preview?period=yearly").set(auth)).status).toBe(400);
  });

  it("gửi thử: 503 khi chưa có SMTP; có SMTP thì gửi kèm bản text và header List-Unsubscribe", async () => {
    const { user, auth } = await seedUser();
    const noSmtp = await api().post("/api/reports/email/send-test").set(auth).send({ period: "weekly" });
    expect(noSmtp.status).toBe(503);

    setTransporterForTesting(mailer);
    const res = await api().post("/api/reports/email/send-test").set(auth).send({ period: "monthly" });
    expect(res.status).toBe(200);
    expect(mailer.sent).toHaveLength(1);
    const mail = mailer.sent[0];
    expect(mail.to).toBe(user.email);
    expect(mail.subject).toMatch(/^Báo cáo tháng/);
    expect(mail.text).toContain("Thu:");
    expect(mail.headers["List-Unsubscribe"]).toMatch(/^<http.*\/api\/reports\/email\/unsubscribe\?token=.+>$/);
    expect(mail.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });

  it("link tắt báo cáo: GET hiện trang xác nhận, POST tắt; token lạ / access token bị từ chối", async () => {
    const { user, auth } = await seedUser({ frequency: "both" });
    const url = new URL(buildUnsubscribeUrl(user.id, "http://api.test"));
    const token = url.searchParams.get("token");
    const path = `/api/reports/email/unsubscribe?token=${encodeURIComponent(token)}`;

    const page = await api().get(path);
    expect(page.status).toBe(200);
    expect(page.text).toContain('<form method="post"');
    expect((await NotificationPreference.findOne({ where: { userId: user.id } })).reportEmailFrequency).toBe("both");

    // form POST tu chinh trang (Origin = domain API, khong nam trong CLIENT_URLS) van chay
    const done = await api().post(path).set("Origin", "http://api.test").type("form").send("List-Unsubscribe=One-Click");
    expect(done.status).toBe(200);
    expect(done.text).toContain("Đã tắt báo cáo");
    expect((await NotificationPreference.findOne({ where: { userId: user.id } })).reportEmailFrequency).toBe("off");

    const accessToken = signAccessToken({ id: user.id });
    expect((await api().post(`/api/reports/email/unsubscribe?token=${accessToken}`)).status).toBe(400);
    expect((await api().get("/api/reports/email/unsubscribe?token=abc")).status).toBe(400);
    // token huy dang ky khong dung lam access token duoc
    expect((await api().get("/api/reports/email/preview").set("Authorization", `Bearer ${token}`)).status).toBe(401);
    expect(auth).toBeTruthy();
  });

  it("cài đặt thông báo lưu được tần suất báo cáo", async () => {
    const { auth } = await createUser();
    const res = await api().put("/api/notifications/preferences").set(auth).send({ reportEmailFrequency: "monthly" });
    expect(res.status).toBe(200);
    expect(res.body.data.preferences.reportEmailFrequency).toBe("monthly");
    expect((await api().put("/api/notifications/preferences").set(auth).send({ reportEmailFrequency: "daily" })).status).toBe(400);
    const again = await api().put("/api/notifications/preferences").set(auth).send({ inAppEnabled: false });
    expect(again.body.data.preferences.reportEmailFrequency).toBe("monthly");
  });
});

describe("Job gửi báo cáo định kỳ", () => {
  it("chỉ gửi người đã bật & đã xác minh, bỏ qua kỳ trống, không gửi trùng, gửi bù trong khung", async () => {
    const monday = formatDate(addDays(today(), -((today().getDay() + 6) % 7)));
    const weekly = await seedUser({ frequency: "weekly" });
    const both = await seedUser({ frequency: "both" });
    const monthlyOnly = await seedUser({ frequency: "monthly" });
    const unverified = await seedUser({ frequency: "weekly", verified: false });
    const { user: idle } = await createUser();
    await NotificationPreference.create({ userId: idle.id, reportEmailFrequency: "weekly" });

    const run = reportEmailJob("weekly");
    expect(await run(monday)).toMatchObject({ note: "SMTP chưa cấu hình" });

    setTransporterForTesting(mailer);
    const first = await run(monday);
    expect(first.failures).toBe(0);
    const recipients = mailer.sent.map((m) => m.to);
    expect(recipients).toEqual(expect.arrayContaining([weekly.user.email, both.user.email]));
    expect(recipients).not.toContain(monthlyOnly.user.email);
    expect(recipients).not.toContain(unverified.user.email);
    expect(recipients).not.toContain(idle.email);
    const to = reportPeriod("weekly", monday).to;
    expect((await NotificationPreference.findOne({ where: { userId: weekly.user.id } })).lastWeeklyReportAt).toBe(to);
    // ky trong cung duoc danh dau -> khong thu lai moi ngay
    expect((await NotificationPreference.findOne({ where: { userId: idle.id } })).lastWeeklyReportAt).toBe(to);

    const count = mailer.sent.length;
    await run(shift(monday, 1)); // chay bu hom sau: khong gui trung
    expect(mailer.sent.length).toBe(count);
    expect(await run(shift(monday, 4))).toMatchObject({ note: "ngoài khung gửi" });
  });
});
