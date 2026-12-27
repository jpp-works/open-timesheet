import * as Sentry from "@sentry/nextjs";
import * as z from "zod";
import { navigationStarted } from "@/lib/navigation-progress";
import { sentryOptions } from "@/lib/sentry";

// Zod tries new Function() when creating schemas; under the CSP, that counts as a violation on
// every page with forms. Without it, validation works the same way.
z.config({ jitless: true });

Sentry.init(sentryOptions());

export function onRouterTransitionStart(href: string, navigationType: string) {
  Sentry.captureRouterTransitionStart(href, navigationType);
  navigationStarted(href);
}
