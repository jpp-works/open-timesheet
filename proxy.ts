import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import createMiddleware from "next-intl/middleware";
import { routing, type AppLocale, type AppPathname } from "./i18n/routing";
import { CODE_HINT_COOKIE } from "./server/auth/code-hint";
import { loadCtxForUser } from "./server/auth/context";
import { landingFor } from "./server/auth/landing";
import { prisma } from "./server/data/db";

// Before each page: language (next-intl) and first access barrier. It is optimistic (looks at the
// session cookie); each area checks everything again in its layout. It imports neither
// i18n/navigation nor the Better Auth configuration: both pull in modules that cannot run here
// (next/root-params, email texts).

const intl = createMiddleware(routing);

/** Entry screens and the demo, open without a session. */
const PUBLIC = new Set<AppPathname>([
  "/entrar",
  "/codigo",
  "/recuperar",
  "/repor-password",
  "/demo",
]);

const externalPath = (pathname: AppPathname, locale: AppLocale) => {
  const external = routing.pathnames[pathname];
  const path = typeof external === "string" ? external : external[locale];
  return `/${locale}${path === "/" ? "" : path}`;
};

/** Public address (/pt/entrar, /en/sign-in…) → language and internal route. */
const ROUTES = new Map<string, { locale: AppLocale; pathname: AppPathname }>();
for (const locale of routing.locales) {
  for (const pathname of Object.keys(routing.pathnames) as AppPathname[]) {
    ROUTES.set(externalPath(pathname, locale), { locale, pathname });
  }
}

function redirectTo(request: NextRequest, pathname: AppPathname, locale: AppLocale) {
  return NextResponse.redirect(new URL(externalPath(pathname, locale), request.url));
}

/**
 * Real session, only in the few cases where it is needed: asks the Better Auth endpoint for it with
 * the request's cookies and confirms in the database that the account can sign in.
 */
async function sessionLanding(
  request: NextRequest,
): Promise<{ pathname: AppPathname; locale: AppLocale } | null> {
  try {
    // Through the app's public address: on Railway, request.url is https to the internal port,
    // which only speaks http ("wrong version number"), and the root gave "Internal Server Error".
    const base = process.env.BETTER_AUTH_URL || request.url;
    const response = await fetch(new URL("/api/auth/get-session", base), {
      headers: { cookie: request.headers.get("cookie") ?? "" },
      cache: "no-store",
      // Never hang the request of someone arriving: with no answer, it goes on without a session.
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return null;
    const session = (await response.json()) as { user?: { id: string } } | null;
    if (!session?.user) return null;
    const ctx = await loadCtxForUser(prisma, session.user.id);
    return ctx ? { pathname: landingFor(ctx), locale: ctx.locale } : null;
  } catch (error) {
    // No answer: goes on as someone without a session (the screen checks everything again).
    console.error("proxy: could not read the session.", error);
    return null;
  }
}

export default async function proxy(request: NextRequest) {
  // Root without a language, with a session: goes to the person's screen in their stored language.
  if (request.nextUrl.pathname === "/" && getSessionCookie(request)) {
    const landing = await sessionLanding(request);
    if (landing) return redirectTo(request, landing.pathname, landing.locale);
  }

  const response = intl(request);
  // Language first: "/" → "/pt", "/entrar" → "/pt/entrar", etc.
  if (response.headers.has("location")) return response;

  const route = ROUTES.get(request.nextUrl.pathname.replace(/(.)\/$/, "$1"));
  if (!route) return response; // unknown route: the app responds with 404

  const { locale, pathname } = route;
  const hasSessionCookie = Boolean(getSessionCookie(request));

  if (PUBLIC.has(pathname)) {
    // The code screen only exists in the middle of a sign-in.
    if (pathname === "/codigo" && !request.cookies.has(CODE_HINT_COOKIE)) {
      return redirectTo(request, "/entrar", locale);
    }
    // Anyone who already has a valid session does not need to sign in again.
    if (pathname === "/entrar" && hasSessionCookie) {
      const landing = await sessionLanding(request);
      if (landing) return redirectTo(request, landing.pathname, landing.locale);
    }
    return response;
  }

  if (!hasSessionCookie) return redirectTo(request, "/entrar", locale);

  if (pathname === "/") {
    const landing = await sessionLanding(request);
    return landing
      ? redirectTo(request, landing.pathname, landing.locale)
      : redirectTo(request, "/entrar", locale);
  }

  return response;
}

export const config = {
  // Everything except the API, Next's internal files and files with an extension.
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
