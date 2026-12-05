/**
 * Kiem thu tich hop (API + MySQL that): Dang ky & xac thuc email, OTP quen mat khau, Dang nhap 2 buoc (2FA), Refresh token xoay vong, Khoa tai khoan khi sai mat khau, OAuth....
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/auth-flows.test.js
 */

import { describe, it, expect, afterAll, vi, beforeEach } from "vitest";
import * as OTPAuth from "otpauth";

const sentCodes = [];
vi.mock("../../src/services/mailService.js", () => ({
  sendOtpEmail: vi.fn(async ({ to, code, purpose }) => {
    sentCodes.push({ to, code, purpose });
  }),
  sendNotificationEmail: vi.fn(async () => null),
}));

const { api, parallel } = await import("../helpers/factory.js");
const env = (await import("../../src/config/env.js")).default;
const { sequelize, User, Otp, RefreshToken, LoginHistory, TwoFactorBackupCode, ActivityLog } = await import("../../src/models/index.js");
const { hashPassword } = await import("../../src/utils/bcrypt.js");
const { hashToken } = await import("../../src/utils/tokenHash.js");

afterAll(() => sequelize.close());
beforeEach(() => {
  sentCodes.length = 0;
});

const PASSWORD = "Matkhau@2026";
let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

const makeUser = async (overrides = {}) => {
  const id = uniq();
  return User.create({
    username: `u_${id}`,
    email: `u_${id}@test.local`,
    hashedPassword: await hashPassword(PASSWORD),
    displayName: "Tester",
    isVerified: true,
    ...overrides,
  });
};

const signIn = (identifier, password = PASSWORD) => api().post("/api/auth/signin").send({ identifier, password });
const cookieOf = (res, name = "refreshToken") => {
  const raw = (res.headers["set-cookie"] || []).find((c) => c.startsWith(`${name}=`));
  return raw ? raw.split(";")[0].slice(name.length + 1) : null;
};
const totpFor = (secret, offsetSteps = 0) =>
  new OTPAuth.TOTP({ algorithm: "SHA1", digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) }).generate({
    timestamp: Date.now() + offsetSteps * 30_000,
  });
const SECRET = new OTPAuth.Secret({ size: 20 }).base32;

describe("Đăng ký & xác thực email", () => {
  it("bắt buộc xác thực: chưa nhập OTP thì không đăng nhập được, OTP lưu dạng hash", async () => {
    const original = env.REQUIRE_EMAIL_VERIFICATION;
    env.REQUIRE_EMAIL_VERIFICATION = true;
    try {
      const id = uniq();
      const email = `new_${id}@test.local`;
      const res = await api().post("/api/auth/signup").send({ username: `new_${id}`, email, password: PASSWORD, displayName: "Mới" });
      expect(res.status).toBe(201);
      expect(res.body.data.verificationRequired).toBe(true);
      const code = sentCodes.find((c) => c.to === email).code;

      const user = await User.findOne({ where: { email } });
      const otp = await Otp.findOne({ where: { userId: user.id, used: false } });
      expect(otp.code).not.toBe(code);
      expect(otp.code).toBe(hashToken(code));

      const blocked = await signIn(email);
      expect(blocked.status).toBe(403);
      expect(blocked.body.code).toBe("EMAIL_NOT_VERIFIED");
      expect(cookieOf(blocked)).toBeNull();

      expect((await api().post("/api/auth/verify-email").send({ email, code, purpose: "verify_email" })).status).toBe(200);
      expect((await signIn(email)).status).toBe(200);
    } finally {
      env.REQUIRE_EMAIL_VERIFICATION = original;
    }
  });

  it("không bắt buộc xác thực khi chưa cấu hình mail", async () => {
    const original = env.REQUIRE_EMAIL_VERIFICATION;
    env.REQUIRE_EMAIL_VERIFICATION = false;
    try {
      const id = uniq();
      const res = await api().post("/api/auth/signup").send({ username: `x_${id}`, email: `x_${id}@test.local`, password: PASSWORD, displayName: "X" });
      expect(res.body.data.verificationRequired).toBe(false);
      expect((await signIn(`x_${id}`)).status).toBe(200);
    } finally {
      env.REQUIRE_EMAIL_VERIFICATION = original;
    }
  });
});

describe("OTP quên mật khẩu", () => {
  it("sai 5 lần thì OTP bị hủy, kể cả lần 6 nhập đúng", async () => {
    const user = await makeUser();
    await api().post("/api/auth/forgot-password").send({ email: user.email }).expect(200);
    const code = sentCodes.at(-1).code;
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i += 1) {
      const r = await api().post("/api/auth/verify-reset-otp").send({ email: user.email, code: wrong, purpose: "reset_password" });
      expect(r.status).toBe(400);
    }
    const r = await api().post("/api/auth/verify-reset-otp").send({ email: user.email, code, purpose: "reset_password" });
    expect(r.status).toBe(400);
  });

  it("luồng đầy đủ: OTP -> reset token -> đổi mật khẩu, thu hồi phiên cũ", async () => {
    const user = await makeUser();
    const login = await signIn(user.username);
    const oldCookie = cookieOf(login);

    await api().post("/api/auth/forgot-password").send({ email: user.email }).expect(200);
    const code = sentCodes.at(-1).code;
    const verified = await api().post("/api/auth/verify-reset-otp").send({ email: user.email, code, purpose: "reset_password" });
    expect(verified.status).toBe(200);
    const { resetToken } = verified.body.data;

    const reset = await api().post("/api/auth/reset-password").send({ email: user.email, resetToken, newPassword: "MatKhauMoi#99" });
    expect(reset.status).toBe(200);
    // dùng lại reset token -> lỗi
    expect((await api().post("/api/auth/reset-password").send({ email: user.email, resetToken, newPassword: "MatKhauKhac#77" })).status).toBe(400);
    expect((await api().post("/api/auth/refresh").set("Cookie", `refreshToken=${oldCookie}`)).status).toBe(401);
    expect((await signIn(user.username, "MatKhauMoi#99")).status).toBe(200);
  });

  it("không lộ email có tồn tại hay không; giới hạn gửi lại", async () => {
    const ghost = await api().post("/api/auth/forgot-password").send({ email: "khong-ton-tai@test.local" });
    expect(ghost.status).toBe(200);
    const ghostVerify = await api().post("/api/auth/verify-reset-otp").send({ email: "khong-ton-tai@test.local", code: "123456", purpose: "reset_password" });
    expect(ghostVerify.status).toBe(400);
    expect(ghostVerify.body.message).not.toMatch(/không tồn tại/i);

    const user = await makeUser();
    await api().post("/api/auth/forgot-password").send({ email: user.email }).expect(200);
    expect((await api().post("/api/auth/forgot-password").send({ email: user.email })).status).toBe(429);
  });
});

describe("Đăng nhập 2 bước (2FA)", () => {
  const enable2FA = (overrides = {}) => makeUser({ twoFactorEnabled: true, twoFactorSecret: SECRET, ...overrides });

  it("mật khẩu đúng -> trả challenge, CHƯA có phiên; mã đúng -> có phiên", async () => {
    const user = await enable2FA();
    const step1 = await signIn(user.username);
    expect(step1.status).toBe(200);
    expect(step1.body.data.requires2FA).toBe(true);
    expect(step1.body.data.twoFactorToken).toBeTruthy();
    expect(step1.body.data.accessToken).toBeUndefined();
    expect(cookieOf(step1)).toBeNull();

    const step2 = await api().post("/api/auth/2fa/verify").send({ twoFactorToken: step1.body.data.twoFactorToken, token: totpFor(SECRET) });
    expect(step2.status).toBe(200);
    expect(step2.body.data.accessToken).toBeTruthy();
    expect(cookieOf(step2)).toBeTruthy();
  });

  it("không dùng lại được cùng một mã TOTP", async () => {
    const user = await enable2FA();
    const code = totpFor(SECRET);
    const c1 = (await signIn(user.username)).body.data.twoFactorToken;
    expect((await api().post("/api/auth/2fa/verify").send({ twoFactorToken: c1, token: code })).status).toBe(200);
    const c2 = (await signIn(user.username)).body.data.twoFactorToken;
    const replay = await api().post("/api/auth/2fa/verify").send({ twoFactorToken: c2, token: code });
    expect(replay.status).toBe(401);
    expect(replay.body.message).toMatch(/đã được sử dụng/);
  });

  it("sai mã 5 lần -> khóa tài khoản, ghi lịch sử FAILED_2FA", async () => {
    const user = await enable2FA();
    const challenge = (await signIn(user.username)).body.data.twoFactorToken;
    const good = totpFor(SECRET);
    const bad = good === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i += 1) {
      expect((await api().post("/api/auth/2fa/verify").send({ twoFactorToken: challenge, token: bad })).status).toBe(401);
    }
    const locked = await api().post("/api/auth/2fa/verify").send({ twoFactorToken: challenge, token: good });
    expect(locked.status).toBe(401);
    expect(locked.body.message).toMatch(/khóa/);
    expect(await LoginHistory.count({ where: { userId: user.id, status: "FAILED_2FA" } })).toBe(4);
  });

  it("backup code chỉ dùng được 1 lần kể cả khi gửi đồng thời", async () => {
    const user = await enable2FA();
    await TwoFactorBackupCode.create({ userId: user.id, codeHash: await hashPassword("abcde12345") });
    const challenges = await Promise.all([signIn(user.username), signIn(user.username), signIn(user.username)]);
    const results = await Promise.all(
      challenges.map((c) =>
        api().post("/api/auth/2fa/verify").send({ twoFactorToken: c.body.data.twoFactorToken, token: "abcde12345", useBackup: true })
      )
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  });
});

describe("Refresh token xoay vòng", () => {
  it("lưu dạng hash, mỗi lần refresh cấp token mới", async () => {
    const user = await makeUser();
    const t1 = cookieOf(await signIn(user.username));
    expect(await RefreshToken.count({ where: { token: t1 } })).toBe(0);
    expect(await RefreshToken.count({ where: { token: hashToken(t1) } })).toBe(1);

    const r1 = await api().post("/api/auth/refresh").set("Cookie", `refreshToken=${t1}`);
    expect(r1.status).toBe(200);
    const t2 = cookieOf(r1);
    expect(t2).toBeTruthy();
    expect(t2).not.toBe(t1);
    expect((await api().post("/api/auth/refresh").set("Cookie", `refreshToken=${t2}`)).status).toBe(200);
  });

  it("nhiều tab refresh cùng lúc: token cũ còn dùng được trong thời gian ân hạn", async () => {
    const user = await makeUser();
    const t1 = cookieOf(await signIn(user.username));
    const results = await parallel(4, () => api().post("/api/auth/refresh").set("Cookie", `refreshToken=${t1}`));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(results.filter((r) => cookieOf(r)).length).toBe(1);
  });

  it("token cũ bị dùng lại sau ân hạn -> thu hồi cả phiên", async () => {
    const user = await makeUser();
    const t1 = cookieOf(await signIn(user.username));
    const t2 = cookieOf(await api().post("/api/auth/refresh").set("Cookie", `refreshToken=${t1}`));
    await RefreshToken.update({ rotatedAt: new Date(Date.now() - 120_000) }, { where: { userId: user.id } });

    const stolen = await api().post("/api/auth/refresh").set("Cookie", `refreshToken=${t1}`);
    expect(stolen.status).toBe(401);
    // phiên hợp lệ (t2) cũng bị thu hồi
    expect((await api().post("/api/auth/refresh").set("Cookie", `refreshToken=${t2}`)).status).toBe(401);
  });

  it("phiên tạo trước khi nâng cấp (token lưu bản rõ) vẫn refresh được và được chuyển sang hash", async () => {
    const user = await makeUser();
    const t1 = cookieOf(await signIn(user.username));
    await RefreshToken.update({ token: t1 }, { where: { token: hashToken(t1) } });
    const r = await api().post("/api/auth/refresh").set("Cookie", `refreshToken=${t1}`);
    expect(r.status).toBe(200);
    const row = await RefreshToken.findOne({ where: { userId: user.id } });
    expect(row.token).toBe(hashToken(cookieOf(r)));
  });

  it("đăng xuất thu hồi phiên; danh sách phiên nhận đúng phiên hiện tại", async () => {
    const user = await makeUser();
    const login = await signIn(user.username);
    const t1 = cookieOf(login);
    const sessions = await api()
      .get("/api/auth/sessions")
      .set("Authorization", `Bearer ${login.body.data.accessToken}`)
      .set("Cookie", `refreshToken=${t1}`);
    expect(sessions.body.data.items.filter((s) => s.isCurrent)).toHaveLength(1);
    await api().post("/api/auth/signout").set("Cookie", `refreshToken=${t1}`).expect(200);
    expect((await api().post("/api/auth/refresh").set("Cookie", `refreshToken=${t1}`)).status).toBe(401);
  });
});

describe("Khóa tài khoản khi sai mật khẩu", () => {
  it("5 lần sai đồng thời vẫn khóa đúng (đếm atomic)", async () => {
    const user = await makeUser();
    await parallel(5, () => signIn(user.username, "SaiMatKhau!1"));
    const res = await signIn(user.username);
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/khóa/);
  });
});

describe("OAuth", () => {
  it("callback thiếu/sai state bị từ chối (chống login CSRF)", async () => {
    const res = await api().get("/api/auth/oauth/google/callback?code=abc&state=xyz");
    expect(res.status).toBe(302);
    expect(new URL(res.headers.location).searchParams.get("error")).toMatch(/không hợp lệ/);
  });

  it("start đặt cookie nonce khớp với state; from ngoài trang bị loại bỏ", async () => {
    const original = { id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET };
    env.GOOGLE_CLIENT_ID = "cid";
    env.GOOGLE_CLIENT_SECRET = "secret";
    try {
      const res = await api().get("/api/auth/oauth/google?from=//evil.com");
      expect(res.status).toBe(302);
      const nonce = cookieOf(res, "oauth_state");
      const state = new URL(res.headers.location).searchParams.get("state");
      const data = JSON.parse(Buffer.from(state, "base64url").toString());
      expect(data.nonce).toBe(nonce);
      expect(data.from).toBe("/");
    } finally {
      env.GOOGLE_CLIENT_ID = original.id;
      env.GOOGLE_CLIENT_SECRET = original.secret;
    }
  });
});

const bearer = (res) => ({ Authorization: `Bearer ${res.body.data.accessToken}` });
const wrongTotp = (secret) => (totpFor(secret) === "000000" ? "111111" : "000000");

describe("Quản lý 2FA khi đã đăng nhập", () => {
  it("setup → bật bằng mã đúng → 10 mã dự phòng; tạo lại mã và tắt đều cần mật khẩu", async () => {
    const user = await makeUser();
    const auth = bearer(await signIn(user.username));

    const setup = await api().get("/api/auth/2fa/setup").set(auth);
    expect(setup.status).toBe(200);
    const { secret, qrCodeDataUrl } = setup.body.data;
    expect(qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);

    expect((await api().post("/api/auth/2fa/enable").set(auth).send({ token: wrongTotp(secret) })).status).toBe(400);
    const enabled = await api().post("/api/auth/2fa/enable").set(auth).send({ token: totpFor(secret) });
    expect(enabled.status).toBe(200);
    const oldCodes = enabled.body.data.backupCodes;
    expect(new Set(oldCodes).size).toBe(10);
    expect(await TwoFactorBackupCode.count({ where: { userId: user.id } })).toBe(10);
    expect((await api().get("/api/auth/2fa/setup").set(auth)).status).toBe(400);

    // Sai mat khau tra 400 chu khong phai 401: 401 lam frontend tuong het phien va tu refresh token
    const wrong = { password: "Sai@123456" };
    expect((await api().post("/api/auth/2fa/backup-codes/regenerate").set(auth).send(wrong)).status).toBe(400);
    const regen = await api().post("/api/auth/2fa/backup-codes/regenerate").set(auth).send({ password: PASSWORD });
    expect(regen.status).toBe(200);
    const newCodes = regen.body.data.backupCodes;

    const challenge = (await signIn(user.username)).body.data.twoFactorToken;
    const verify = (token) => api().post("/api/auth/2fa/verify").send({ twoFactorToken: challenge, token, useBackup: true });
    expect((await verify(oldCodes[0])).status).toBe(401);
    expect((await verify(newCodes[0])).status).toBe(200);

    expect((await api().post("/api/auth/2fa/disable").set(auth).send(wrong)).status).toBe(400);
    expect((await api().post("/api/auth/2fa/disable").set(auth).send({ password: PASSWORD })).status).toBe(200);
    await user.reload();
    expect(user.twoFactorEnabled).toBe(false);
    expect(user.twoFactorSecret).toBeNull();
    expect(await TwoFactorBackupCode.count({ where: { userId: user.id } })).toBe(0);
    const plain = await signIn(user.username);
    expect(plain.body.data.requires2FA).toBeFalsy();
    expect(plain.body.data.accessToken).toBeTruthy();

    const actions = (await ActivityLog.findAll({ where: { userId: user.id }, order: [["id", "ASC"]] })).map((l) => l.action);
    expect(actions).toEqual(["enable_2fa", "regenerate_backup_codes", "disable_2fa"]);
  });
});

describe("Đổi mật khẩu", () => {
  it("sai mật khẩu hiện tại, mật khẩu yếu hoặc trùng mật khẩu cũ → 400", async () => {
    const user = await makeUser();
    const auth = bearer(await signIn(user.username));
    const change = (body) => api().put("/api/auth/change-password").set(auth).send(body);
    expect((await change({ currentPassword: "Sai@123456", newPassword: "MoiHon@2027" })).status).toBe(400);
    expect((await change({ currentPassword: PASSWORD, newPassword: "abcdefgh" })).status).toBe(400);
    expect((await change({ currentPassword: PASSWORD, newPassword: PASSWORD })).status).toBe(400);
    expect((await signIn(user.username)).status).toBe(200);
  });

  it("thành công: thu hồi mọi phiên, mật khẩu cũ hết dùng được, có nhật ký", async () => {
    const user = await makeUser();
    const first = await signIn(user.username);
    const second = await signIn(user.username);
    const res = await api().put("/api/auth/change-password").set(bearer(first))
      .send({ currentPassword: PASSWORD, newPassword: "MoiHon@2027" });
    expect(res.status).toBe(200);
    expect(await RefreshToken.count({ where: { userId: user.id, revoked: false } })).toBe(0);
    const refresh = await api().post("/api/auth/refresh").set("Cookie", `refreshToken=${cookieOf(second)}`);
    expect(refresh.status).toBe(401);
    expect((await signIn(user.username)).status).toBe(401);
    expect((await signIn(user.username, "MoiHon@2027")).status).toBe(200);
    expect(await ActivityLog.count({ where: { userId: user.id, action: "change_password" } })).toBe(1);
  });
});
