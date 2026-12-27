"use server";

import { headers } from "next/headers";
import { hasLocale } from "next-intl";
import { after } from "next/server";
import { redirect } from "@/i18n/navigation";
import { routing, type AppLocale, type AppPathname } from "@/i18n/routing";
import { auth } from "@/server/auth/better-auth";
import { loadCtxForUser } from "@/server/auth/context";
import { landingFor } from "@/server/auth/landing";
import { getActionCtx, getCtx } from "@/server/auth/session";
import { prisma } from "@/server/data/db";
import {
  countDemoCopies,
  createDemoCopy,
  DEMO_MAX_COPIES,
  DEMO_ROLES,
  demoUserFor,
  removeExpiredDemoCopies,
  type DemoRole,
} from "@/server/demo/copies";
import { clientIp, demoEntryLimiter } from "@/server/demo/rate-limit";

// Demo mode (Phase 11 decisions): entering without a sign-in into a copy of the visitor's own,
// switching role ("Ver como") and leaving for the real sign-in ("Entrar").

export type DemoResult = { ok: false; error: "demoFull" | "tooMany" | "generic" };

/**
 * Session in one of the copy's accounts; before that, ends whichever one there is (visitor or real
 * account).
 */
async function signInAs(userId: string, locale: AppLocale): Promise<AppPathname> {
  const requestHeaders = await headers();
  try {
    await auth.api.signOut({ headers: requestHeaders });
  } catch {
    // No session: nothing to end.
  }
  await prisma.user.update({ where: { id: userId }, data: { locale } });
  await auth.api.signInDemoVisitor({ body: { userId }, headers: requestHeaders });
  const ctx = await loadCtxForUser(prisma, userId);
  return ctx ? landingFor(ctx) : "/entrar";
}

/** /demo: a new copy of the sample company, starting as admin, on the dashboard. */
export async function startDemoAction(locale: AppLocale): Promise<DemoResult> {
  // The language comes from the client and is stored in the copy.
  if (!hasLocale(routing.locales, locale)) return { ok: false, error: "generic" };
  const now = new Date();
  // The copies of people who have left are deleted after the response, without delaying whoever
  // arrives.
  after(() => removeExpiredDemoCopies(prisma, new Date()));

  // Someone who returns with the demo still open stays in their copy.
  const current = await getCtx();
  if (current?.kind === "member" && current.isDemo) {
    redirect({ href: landingFor(current), locale });
  }

  // 10 new copies per hour and per IP.
  if (!demoEntryLimiter.hit(clientIp(await headers()))) return { ok: false, error: "tooMany" };

  let destination: AppPathname;
  try {
    if ((await countDemoCopies(prisma, now)) >= DEMO_MAX_COPIES) {
      return { ok: false, error: "demoFull" };
    }
    const { adminUserId } = await createDemoCopy(prisma, now);
    await signInAs(adminUserId, locale);
    // The specification opens the demo on the dashboard (the admin lands on Hours by default).
    destination = "/dashboard";
  } catch (error) {
    console.error("Demo: could not create the copy.", error);
    return { ok: false, error: "generic" };
  }
  redirect({ href: destination, locale });
  return { ok: false, error: "generic" };
}

/** "Ver como": switches to the person with that role in the same copy. */
export async function switchDemoRoleAction(locale: AppLocale, role: DemoRole): Promise<DemoResult> {
  if (!DEMO_ROLES.includes(role) || !hasLocale(routing.locales, locale)) {
    return { ok: false, error: "generic" };
  }
  const ctx = await getActionCtx();
  if (ctx?.kind !== "member" || !ctx.isDemo) return { ok: false, error: "generic" };

  let destination: AppPathname;
  try {
    const userId = await demoUserFor(prisma, ctx.companyId, role);
    if (!userId) return { ok: false, error: "generic" };
    destination = await signInAs(userId, locale);
  } catch (error) {
    console.error("Demo: could not switch role.", error);
    return { ok: false, error: "generic" };
  }
  redirect({ href: destination, locale });
  return { ok: false, error: "generic" };
}

/** "Entrar": ends the visitor session and opens the real sign-in. */
export async function leaveDemoAction(locale: AppLocale): Promise<void> {
  try {
    await auth.api.signOut({ headers: await headers() });
  } catch {
    // No session: goes on to the sign-in screen all the same.
  }
  redirect({ href: "/entrar", locale });
}
