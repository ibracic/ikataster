// Optional error reporting (Sentry-compatible, e.g. Bugsink). Disabled unless the
// build sets VITE_ERRORS_DSN. The SDK is loaded lazily so it costs nothing otherwise.
const IGNORE = [/Failed to fetch/i, /Load failed/i, /NetworkError/i, /AbortError/i, /ResizeObserver loop/i];

type Frame = { filename?: string };
type ErrEvent = { exception?: { values?: { stacktrace?: { frames?: Frame[] } }[] } };

/** Headless crawlers (e.g. Deno-based "Obscura") run the app with fake WebGL and crash in MapLibre: not real users. */
export function isBotEvent(event: ErrEvent): boolean {
  if (typeof navigator !== "undefined" && (navigator.webdriver || /HeadlessChrome|bot|crawler|spider/i.test(navigator.userAgent))) return true;
  return (event.exception?.values ?? []).some((v) => (v.stacktrace?.frames ?? []).some((f) => /^ext:|obscura|^deno:/i.test(f.filename ?? "")));
}

export const dropEvent = (event: ErrEvent) => (typeof navigator !== "undefined" && navigator.onLine === false) || isBotEvent(event);

export function initErrorReporting(): void {
  const dsn = import.meta.env.VITE_ERRORS_DSN as string | undefined;
  if (!dsn || typeof window === "undefined") return;
  import("@sentry/browser")
    .then((Sentry) => {
      Sentry.init({
        dsn,
        environment: "production",
        release: import.meta.env.VITE_RELEASE as string | undefined,
        tracesSampleRate: 0,
        sendDefaultPii: false,
        ignoreErrors: IGNORE,
        beforeSend: (event) => (dropEvent(event) ? null : event),
      });
    })
    .catch(() => {});
}
