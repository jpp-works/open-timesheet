import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import createNextIntlPlugin from "next-intl/plugin";

// Content-Security-Policy: only the site itself and Sentry's EU region. 'unsafe-inline' for scripts
// because the nonce forced every page to be generated on every request (it turned cacheComponents
// off); left for later. In development, Next needs eval and the WebSocket to reload code.
const dev = process.env.NODE_ENV !== "production";
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self'",
  "font-src 'self'",
  `connect-src 'self' https://*.ingest.de.sentry.io${dev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  cacheComponents: true,
  // No "X-Powered-By: Next.js" in the responses.
  poweredByHeader: false,
  partialPrefetching: true,
  experimental: {
    // The company logo (up to 1 MB) is uploaded through a Server Action.
    serverActions: { bodySizeLimit: "2mb" },
  },
  // Basic security headers on every response (Phase 10). HSTS only applies over HTTPS, so it does
  // not affect development on localhost.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      {
        // All but the logo: Next does not merge two CSPs (the next.config one wins), and /api/logo
        // has its own, tighter one (sandbox), for an SVG opened directly.
        source: "/((?!api/logo).*)",
        headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy }],
      },
    ];
  },
};

const withNextIntl = createNextIntlPlugin();

export default withSentryConfig(withNextIntl(nextConfig), {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  // Without a token (development, CI without secrets) no source maps are sent.
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  silent: !process.env.CI,
  telemetry: false,
});
