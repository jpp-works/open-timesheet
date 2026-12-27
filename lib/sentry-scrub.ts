import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";

// The password recovery token never goes to Sentry. It travels in the path of the email link
// (/api/auth/reset-password/<token>) and in the ?token= of the reset password screen. The token is
// removed from the path, along with everything after the "?" (params are not collected either:
// dataCollection in sentry.ts).

const RESET_PATH = /(\/reset-password\/)[^/?#\s]+/g;
// Address params only (?a=b…): a "?" at the end of a sentence stays.
const QUERY = /\?(?=[^\s#]*=)[^\s#]*/g;

export function scrubUrl(value: string): string {
  return value.replace(RESET_PATH, "$1[token]").replace(QUERY, "");
}

const scrub = <T>(value: T): T => (typeof value === "string" ? (scrubUrl(value) as T) : value);

export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb {
  const next: Breadcrumb = { ...crumb };
  if (next.message !== undefined) next.message = scrub(next.message);
  if (next.data) {
    const data: Record<string, unknown> = { ...next.data };
    for (const key of ["url", "from", "to"]) {
      if (key in data) data[key] = scrub(data[key]);
    }
    next.data = data;
  }
  return next;
}

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const next: ErrorEvent = { ...event };
  if (next.message !== undefined) next.message = scrub(next.message);
  if (next.transaction !== undefined) next.transaction = scrub(next.transaction);
  if (next.request) {
    const { query_string: _dropped, ...request } = next.request;
    next.request = { ...request, ...(request.url !== undefined && { url: scrub(request.url) }) };
  }
  if (next.breadcrumbs) next.breadcrumbs = next.breadcrumbs.map(scrubBreadcrumb);
  // captureRequestError stores the request path here, with the token if it is the email link.
  const nextjs = next.contexts?.nextjs as Record<string, unknown> | undefined;
  if (nextjs && "request_path" in nextjs) {
    next.contexts = {
      ...next.contexts,
      nextjs: { ...nextjs, request_path: scrub(nextjs.request_path) },
    };
  }
  if (next.exception?.values) {
    next.exception = {
      ...next.exception,
      values: next.exception.values.map((value) => ({ ...value, value: scrub(value.value) })),
    };
  }
  return next;
}
