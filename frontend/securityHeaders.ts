/**
 * Header bao mat cua frontend - MOT nguon duy nhat:
 *  - vite preview (E2E chay duoi CSP that -> vi pham CSP lam hong tinh nang se bi bat)
 *  - vercel.json va nginx.conf phai khop (test src/test/securityHeaders.test.ts kiem tra)
 *
 * script-src 'self': khong script inline / CDN -> XSS khong chen duoc script.
 * style-src 'unsafe-inline': React/Radix/Recharts dung style attribute, Sonner chen <style>.
 * connect-src https: wss:: API (Render) va Sentry o domain khac; co the thu hep ve dung
 * domain API khi da co ten mien co dinh.
 */
// Danh sach chi thi CSP; extraConnect = nguon them cho connect-src (chi dung khi chay tren may)
const directives = (extraConnect: string[] = []) => ({
  "default-src": ["'self'"],
  "script-src": ["'self'"],
  "style-src": ["'self'", "'unsafe-inline'"],
  "img-src": ["'self'", "data:", "blob:", "https:"],
  "font-src": ["'self'", "data:"],
  "connect-src": ["'self'", "https:", "wss:", ...extraConnect],
  "media-src": ["'self'", "blob:"],
  "worker-src": ["'self'"],
  "manifest-src": ["'self'"],
  "frame-src": ["'self'"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
});

/** Ghep cac chi thi thanh chuoi CSP: "ten gia-tri; ten gia-tri..." */
const serialize = (d: Record<string, string[]>) =>
  Object.entries(d)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");

/** CSP production (HTTPS) */
export const PRODUCTION_CSP = `${serialize(directives())}; upgrade-insecure-requests`;

/** Micro cho nhap bang giong noi, camera cho chup hoa don; tat het cai khac */
export const PERMISSIONS_POLICY = "camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), serial=(), bluetooth=()";

/** Toan bo header bao mat ban production (vercel.json / nginx.conf phai khop dung bo nay) */
export const PRODUCTION_HEADERS: Record<string, string> = {
  "Content-Security-Policy": PRODUCTION_CSP,
  "Permissions-Policy": PERMISSIONS_POLICY,
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};

/** vite preview tren may (HTTP, API localhost): cung chinh sach, them localhost cho API/socket */
export const previewHeaders = (): Record<string, string> => ({
  ...PRODUCTION_HEADERS,
  "Content-Security-Policy": serialize(
    directives(["http://localhost:*", "http://127.0.0.1:*", "ws://localhost:*", "ws://127.0.0.1:*"])
  ),
  "Strict-Transport-Security": "max-age=0",
});
