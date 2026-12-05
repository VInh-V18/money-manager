/**
 * Trang dang nhap (/signin): mat khau (username hoac email), passkey, Google / Facebook / GitHub.
 * Tai khoan bat 2FA -> buoc nhap ma TOTP hoac ma du phong (ca khi dang nhap bang OAuth, /oauth/callback chuyen sang day).
 * Dang nhap xong quay ve trang dinh mo (from), chi chap nhan duong dan noi bo de tranh chuyen huong ra trang la.
 */

import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { TrendingUp, Eye, EyeOff, Chrome, Fingerprint, Github, Globe2, ShieldCheck, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuthStore } from "@/stores/useAuthStore";
import { authService, type OAuthProvider } from "@/services/authService";
import { passkeySupported } from "@/lib/passkey";

const schema = z.object({
  identifier: z.string().min(1, "Vui lòng nhập email hoặc username"),
  password: z.string().min(1, "Vui lòng nhập mật khẩu"),
});
type FormData = z.infer<typeof schema>;

/** Buoc 2: nhap ma TOTP (hoac backup code) khi tai khoan bat 2FA */
function TwoFactorStep({
  twoFactorToken,
  onDone,
  onBack,
}: {
  twoFactorToken: string;
  onDone: () => void;
  onBack: () => void;
}) {
  const verify2FA = useAuthStore((s) => s.verify2FA);
  const loading = useAuthStore((s) => s.loading);
  const [code, setCode] = useState("");
  const [useBackup, setUseBackup] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = code.trim();
    if (!value) return;
    // Sai ma -> xoa o nhap de nhap lai (store da hien loi)
    const ok = await verify2FA(twoFactorToken, value, useBackup);
    if (ok) onDone();
    else setCode("");
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3 text-sm">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" />
        <p className="text-muted-foreground">
          {useBackup
            ? "Nhập một mã dự phòng (backup code) bạn đã lưu khi bật 2FA. Mỗi mã chỉ dùng được 1 lần."
            : "Mở ứng dụng xác thực (Google Authenticator, Authy...) và nhập mã 6 số."}
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="twofa-code">{useBackup ? "Mã dự phòng" : "Mã xác thực"}</Label>
        <Input
          id="twofa-code"
          autoFocus
          autoComplete="one-time-code"
          inputMode={useBackup ? "text" : "numeric"}
          maxLength={useBackup ? 20 : 6}
          value={code}
          // Ma TOTP chi gom so; ma du phong giu nguyen
          onChange={(e) => setCode(useBackup ? e.target.value : e.target.value.replace(/\D/g, ""))}
          placeholder={useBackup ? "vd: 3f9a1c2b7e" : "123456"}
          className="text-center text-lg tracking-[0.3em]"
        />
      </div>
      <Button type="submit" className="w-full" loading={loading} disabled={!useBackup && code.length !== 6}>
        Xác nhận
      </Button>
      <div className="flex items-center justify-between text-xs">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-muted-foreground hover:underline">
          <ArrowLeft className="size-3" /> Quay lại
        </button>
        <button
          type="button"
          onClick={() => {
            setUseBackup((v) => !v);
            setCode("");
          }}
          className="text-primary hover:underline"
        >
          {useBackup ? "Dùng mã từ ứng dụng" : "Dùng mã dự phòng"}
        </button>
      </div>
    </form>
  );
}

export default function SignInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const signIn = useAuthStore((s) => s.signIn);
  const signInWithPasskey = useAuthStore((s) => s.signInWithPasskey);
  const loading = useAuthStore((s) => s.loading);
  const accessToken = useAuthStore((s) => s.accessToken);
  const [showPwd, setShowPwd] = useState(false);

  // Trang muốn về sau khi login: từ state (ProtectedRoute) hoặc query param (interceptor)
  const searchParams = new URLSearchParams(location.search);
  const navState = location.state as { from?: string; twoFactorToken?: string } | null;
  const fromQuery = searchParams.get("from");
  const rawRedirect = navState?.from || fromQuery || "/";
  // chi cho phep duong dan noi bo
  const redirectTo = /^\/(?!\/)/.test(rawRedirect) ? rawRedirect : "/";
  // OAuth callback co the chuyen sang day kem challenge 2FA
  const [twoFactorToken, setTwoFactorToken] = useState<string | null>(navState?.twoFactorToken ?? null);

  const { register, handleSubmit, formState: { errors } } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { identifier: "", password: "" },
  });

  // Da dang nhap (vd mo lai /signin) -> vao thang trang dich
  if (accessToken) return <Navigate to={redirectTo} replace />;

  // Dang nhap bang mat khau: thanh cong / can 2FA / chua xac minh email (chuyen sang trang xac minh)
  const onSubmit = async (data: FormData) => {
    const result = await signIn(data.identifier, data.password);
    if (result.status === "success") navigate(redirectTo, { replace: true });
    else if (result.status === "2fa") setTwoFactorToken(result.twoFactorToken);
    else if (result.status === "unverified") navigate(`/verify-email?email=${encodeURIComponent(result.email)}`);
  };

  /** OAuth: ca trang chuyen sang backend -> nha cung cap -> quay ve /oauth/callback */
  const handleOAuthLogin = (provider: OAuthProvider) => {
    // Pass `from` so the OAuth flow returns the user to the right page after login
    const params = redirectTo !== "/" ? `?from=${encodeURIComponent(redirectTo)}` : "";
    window.location.href = authService.oauthUrl(provider) + params;
  };

  return (
    <div className="flex min-h-dvh items-start justify-center overflow-y-auto bg-gradient-to-br from-blue-50 via-background to-indigo-50 px-4 py-6 dark:from-blue-950/20 dark:via-background dark:to-indigo-950/20 sm:items-center">
      <Card className="w-full max-w-md shadow-lg">
        <CardHeader className="space-y-3 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-blue-600 text-white shadow-md">
            <TrendingUp className="size-6" />
          </div>
          <CardTitle className="text-2xl"><h1>Money Manager</h1></CardTitle>
          <CardDescription>
            {twoFactorToken ? "Xác thực 2 bước" : "Đăng nhập để quản lý chi tiêu của bạn"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {twoFactorToken ? (
            <TwoFactorStep
              twoFactorToken={twoFactorToken}
              onDone={() => navigate(redirectTo, { replace: true })}
              onBack={() => setTwoFactorToken(null)}
            />
          ) : (
          <>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="identifier">Email hoặc Username</Label>
              <Input id="identifier" {...register("identifier")} placeholder="Email hoặc username" />
              <p className="min-h-4 text-xs text-destructive" aria-live="polite">
                {errors.identifier?.message}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Mật khẩu</Label>
                <Link to="/forgot-password" className="text-xs text-primary hover:underline">
                  Quên mật khẩu?
                </Link>
              </div>
              <div className="relative">
                <Input
                  id="password"
                  type={showPwd ? "text" : "password"}
                  {...register("password")}
                  placeholder="********"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="absolute right-1 top-1"
                  aria-label={showPwd ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  aria-pressed={showPwd}
                  onClick={() => setShowPwd((v) => !v)}
                >
                  {showPwd ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </Button>
              </div>
              <p className="min-h-4 text-xs text-destructive" aria-live="polite">
                {errors.password?.message}
              </p>
            </div>

            <Button type="submit" className="w-full" loading={loading}>
              Đăng nhập
            </Button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-border" />
            <span className="text-xs text-muted-foreground">Hoặc đăng nhập bằng</span>
            <div className="h-px flex-1 bg-border" />
          </div>

          {/* Nut passkey chi hien khi trinh duyet ho tro WebAuthn */}
          {passkeySupported() && (
            <Button
              type="button"
              variant="outline"
              className="mb-2 w-full"
              disabled={loading}
              onClick={async () => {
                if (await signInWithPasskey()) navigate(redirectTo, { replace: true });
              }}
            >
              <Fingerprint className="mr-2 size-4" />
              Passkey (vân tay, khuôn mặt, PIN)
            </Button>
          )}

          <div className="grid gap-2 sm:grid-cols-3">
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => handleOAuthLogin("google")}
            >
              <Chrome className="mr-2 size-4" />
              Google
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => handleOAuthLogin("facebook")}
            >
              <Globe2 className="mr-2 size-4" />
              Facebook
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => handleOAuthLogin("github")}
            >
              <Github className="mr-2 size-4" />
              GitHub
            </Button>
          </div>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            Chưa có tài khoản?{" "}
            <Link to="/signup" className="text-primary font-medium hover:underline">
              Đăng ký
            </Link>
          </p>
          </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
