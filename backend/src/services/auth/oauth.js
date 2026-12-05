/** Dang nhap OAuth (Google/GitHub/Facebook): doi code lay ho so, lien ket hoac tao tai khoan */
import crypto from "crypto";
import { Category, sequelize, User } from "../../models/index.js";
import { hashPassword } from "../../utils/bcrypt.js";
import { sign2FAChallengeToken } from "../../utils/jwt.js";
import env from "../../config/env.js";
import { badRequest, unauthorizedError } from "../../utils/errors.js";
import { assertNotLocked } from "./login.js";
import { issueSession } from "./sessions.js";
import { recordLoginHistory } from "./history.js";
import { createDefaultCategories } from "./signup.js";

const oauthProviders = {
  google: {
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    profileUrl: "https://www.googleapis.com/oauth2/v3/userinfo",
    clientId: () => env.GOOGLE_CLIENT_ID,
    clientSecret: () => env.GOOGLE_CLIENT_SECRET,
    scope: "openid email profile",
    mapProfile: (profile) => ({
      providerUserId: profile.sub,
      // Chi tin email Google da xac thuc (tranh chiem tai khoan qua email chua xac thuc)
      email: profile.email_verified === false ? null : profile.email,
      emailUnverified: profile.email_verified === false,
      displayName: profile.name || profile.email,
      avatarUrl: profile.picture || null,
    }),
  },
  facebook: {
    authUrl: "https://www.facebook.com/v19.0/dialog/oauth",
    tokenUrl: "https://graph.facebook.com/v19.0/oauth/access_token",
    profileUrl: "https://graph.facebook.com/me?fields=id,name,email,picture.type(large)",
    clientId: () => env.FACEBOOK_CLIENT_ID,
    clientSecret: () => env.FACEBOOK_CLIENT_SECRET,
    scope: "email,public_profile",
    mapProfile: (profile) => ({
      providerUserId: profile.id,
      email: profile.email,
      displayName: profile.name || profile.email,
      avatarUrl: profile.picture?.data?.url || null,
    }),
  },
  github: {
    authUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    profileUrl: "https://api.github.com/user",
    emailUrl: "https://api.github.com/user/emails",
    clientId: () => env.GITHUB_CLIENT_ID,
    clientSecret: () => env.GITHUB_CLIENT_SECRET,
    scope: "read:user user:email",
    mapProfile: (profile, email) => ({
      providerUserId: profile.id,
      email,
      displayName: profile.name || profile.login || email,
      avatarUrl: profile.avatar_url || null,
    }),
  },
};

/** Cau hinh cua 1 nha cung cap; nem loi neu ten la hoac chua dat client id / secret trong .env */
const getOAuthProvider = (provider) => {
  const config = oauthProviders[provider];
  if (!config) throw badRequest("Nhà cung cấp OAuth không hợp lệ");
  if (!config.clientId() || !config.clientSecret()) {
    throw badRequest(`Chưa cấu hình OAuth ${provider}`);
  }
  return config;
};

/** URL trang dong y cua nha cung cap (trinh duyet duoc chuyen toi day). `state` chong gia mao, kiem tra lai o callback. */
export const getOAuthStartUrl = ({ provider, redirectUri, state }) => {
  const config = getOAuthProvider(provider);
  const params = new URLSearchParams({
    client_id: config.clientId(),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: config.scope,
    state,
  });
  if (provider === "google") {
    params.set("access_type", "offline");
    params.set("prompt", "select_account");
  }
  return `${config.authUrl}?${params.toString()}`;
};

/** Doi `code` nha cung cap tra ve lay access token cua ho (goi tu may chu toi may chu, kem client secret) */
const exchangeOAuthCode = async ({ provider, code, redirectUri }) => {
  const config = getOAuthProvider(provider);
  const params = new URLSearchParams({
    client_id: config.clientId(),
    client_secret: config.clientSecret(),
    code,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });

  const response = await fetch(config.tokenUrl, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    const reason = data.error_description || data.error_message || (data.error?.message) || data.error || "Không lấy được OAuth access token";
    throw unauthorizedError(`[${provider}] ${reason} (redirect_uri: ${redirectUri})`);
  }
  return data.access_token;
};

/** Lay ho so nguoi dung tu nha cung cap. GitHub: email lay rieng, chi nhan email da xac thuc. */
const fetchOAuthProfile = async (provider, accessToken) => {
  const config = getOAuthProvider(provider);
  const profileRes = await fetch(config.profileUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      "User-Agent": "money-manager",
    },
  });
  const profile = await profileRes.json().catch(() => ({}));
  if (!profileRes.ok) throw unauthorizedError("Không lấy được thông tin OAuth user");

  if (provider !== "github") return config.mapProfile(profile);

  const emailRes = await fetch(config.emailUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      "User-Agent": "money-manager",
    },
  });
  const emails = await emailRes.json().catch(() => []);
  const primary = Array.isArray(emails)
    ? emails.find((item) => item.primary && item.verified) || emails.find((item) => item.verified)
    : null;
  return config.mapProfile(profile, primary?.email || profile.email);
};

/** Email dung lam khoa tai khoan; tai khoan khong co email -> email gia "<provider>_<id>@oauth.local" (khong trung ai) */
const buildOAuthEmail = (provider, profile) => {
  if (profile.email) return profile.email;
  if (!profile.providerUserId) return null;
  return `${provider}_${profile.providerUserId}@oauth.local`;
};

/** Sinh username tu phan truoc "@", them hau to _1, _2... neu da co nguoi dung */
const makeOAuthUsername = async (email) => {
  const base = email.split("@")[0].replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 40) || "oauth_user";
  let username = base;
  let index = 0;
  while (await User.findOne({ where: { username } })) {
    index += 1;
    username = `${base}_${index}`;
  }
  return username;
};

/**
 * Dang nhap bang OAuth: lay ho so -> tim tai khoan theo email (chua co thi tao moi kem danh muc mac dinh)
 * -> neu da bat 2FA thi tra thu thach 2FA, khong thi cap phien dang nhap.
 */
export const signInWithOAuthService = async ({
  provider,
  code,
  redirectUri,
  userAgent,
  ipAddress,
}) => {
  const oauthToken = await exchangeOAuthCode({ provider, code, redirectUri });
  const profile = await fetchOAuthProfile(provider, oauthToken);
  if (profile.emailUnverified) {
    throw unauthorizedError("Email của tài khoản Google chưa được xác thực");
  }
  const email = buildOAuthEmail(provider, profile);
  if (!email) throw unauthorizedError("Tài khoản OAuth không có email");

  let user = await User.findOne({ where: { email } });
  if (!user) {
    user = await sequelize.transaction(async (dbTx) => {
      const createdUser = await User.create(
        {
          username: await makeOAuthUsername(email),
          email,
          // Mat khau ngau nhien khong ai biet: tai khoan chi dang nhap qua OAuth (hoac dat lai mat khau qua email)
          hashedPassword: await hashPassword(crypto.randomBytes(32).toString("hex")),
          displayName: profile.displayName || email,
          avatarUrl: profile.avatarUrl,
          isVerified: true,
          passwordChangedAt: new Date(),
        },
        { transaction: dbTx }
      );
      await Category.bulkCreate(createDefaultCategories(createdUser.id), { transaction: dbTx });
      return createdUser;
    });
  } else {
    // Email da xac thuc o nha cung cap -> danh dau tai khoan da xac thuc; chi dien ten / anh neu dang trong
    await user.update({
      isVerified: true,
      displayName: user.displayName || profile.displayName,
      avatarUrl: user.avatarUrl || profile.avatarUrl,
    });
  }

  assertNotLocked(user);
  // OAuth khong duoc bo qua 2FA
  if (user.twoFactorEnabled) {
    return { requires2FA: true, twoFactorToken: sign2FAChallengeToken(user.id) };
  }

  const session = await issueSession(user, { userAgent, ipAddress });
  await recordLoginHistory({
    userId: user.id,
    email: user.email,
    status: "OAUTH_SUCCESS",
    userAgent,
    ipAddress,
  });
  return session;
};
