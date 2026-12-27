import { afterEach, describe, expect, it, vi } from "vitest";
import { sentryOptions } from "./sentry";
import { scrubBreadcrumb, scrubEvent } from "./sentry-scrub";

const DSN = "https://key@o0.ingest.sentry.io/0";

describe("sentryOptions", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("only active in production and with a DSN", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", DSN);
    expect(sentryOptions().enabled).toBe(true);
  });

  it("off in production without a DSN", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    expect(sentryOptions().enabled).toBe(false);
  });

  it("off in development, even with a DSN", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", DSN);
    expect(sentryOptions().enabled).toBe(false);
  });

  // Changed on 22 Nov 2026: it checked sendDefaultPii, which no longer exists in Sentry 11 and
  // turned nothing off. Collection is turned off in dataCollection.
  it("never sends personal data", () => {
    expect(sentryOptions().dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    });
  });

  it("only sends errors, with the password recovery token filtered out", () => {
    const options = sentryOptions();
    expect(options.tracesSampleRate).toBe(0);
    expect(options.beforeSend).toBe(scrubEvent);
    expect(options.beforeBreadcrumb).toBe(scrubBreadcrumb);
  });
});
