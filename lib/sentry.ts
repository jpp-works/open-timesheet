import { scrubBreadcrumb, scrubEvent } from "./sentry-scrub";

// Options shared by Sentry in the browser, on the server and at the edge. Only sends errors in
// production and only when there is a DSN; nothing is sent in development. docs/SPECIFICATION.md:
// errors only, no personal data (GDPR). In Sentry 11 sendDefaultPii no longer exists: collection is
// turned off in dataCollection.
export function sentryOptions() {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  return {
    dsn,
    enabled: process.env.NODE_ENV === "production" && Boolean(dsn),
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? "production",
    // Errors only: no timing measurements (they carried the raw address).
    tracesSampleRate: 0,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    // The password recovery token, in the path or after the "?", never leaves.
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  } satisfies Parameters<typeof import("@sentry/nextjs").init>[0];
}
