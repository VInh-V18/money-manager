/**
 * Giam sat loi frontend (Sentry) - chi tai SDK khi co VITE_SENTRY_DSN, nen ban
 * build khong cau hinh Sentry khong ton them byte nao cho nguoi dung.
 */
type SentryModule = typeof import("@sentry/react");

let sentry: SentryModule | null = null;
let loading: Promise<SentryModule | null> | null = null;

const DSN = import.meta.env.VITE_SENTRY_DSN as string | undefined;

/** Tai SDK Sentry (1 lan) neu co DSN; tra promise de cho khi can */
export const initMonitoring = () => {
  if (!DSN || loading) return loading;
  loading = import("@sentry/react")
    .then((mod) => {
      mod.init({
        dsn: DSN,
        environment: import.meta.env.MODE,
        release: import.meta.env.VITE_APP_VERSION as string | undefined,
        tracesSampleRate: Number(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE) || 0,
        // khong gui noi dung form / so tien trong breadcrumb console
        beforeBreadcrumb: (crumb) => (crumb.category === "console" ? null : crumb),
      });
      sentry = mod;
      return mod;
    })
    .catch(() => null);
  return loading;
};

/** Gui 1 loi len Sentry kem du lieu ngu canh (khong lam gi neu chua bat) */
export const reportError = (error: unknown, context?: Record<string, unknown>) => {
  if (!sentry) return;
  sentry.withScope((scope) => {
    if (context) scope.setExtras(context);
    sentry?.captureException(error);
  });
};

/** Gan id nguoi dung cho loi gui len (chi id, khong gui email / ten) */
export const setMonitoringUser = (userId: number | string | null) => {
  sentry?.setUser(userId ? { id: String(userId) } : null);
};
