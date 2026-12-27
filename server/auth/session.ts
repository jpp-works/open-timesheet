import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { after } from "next/server";
import { prisma } from "@/server/data/db";
import { touchDemoCopy } from "@/server/demo/copies";
import { clientIp, demoActionLimiter } from "@/server/demo/rate-limit";
import { auth } from "./better-auth";
import { loadCtxForUser, type SessionCtx } from "./context";

/**
 * The session context of the current request (one read per request). Null without a valid session.
 * Reads the headers, so whoever uses it has to be inside <Suspense>.
 */
export const getCtx = cache(async (): Promise<SessionCtx | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const ctx = await loadCtxForUser(prisma, session.user.id);
  // Demo copy in use: 2 more hours until it is deleted (after the response).
  if (ctx?.kind === "member" && ctx.isDemo) {
    const companyId = ctx.companyId;
    after(() => touchDemoCopy(prisma, companyId, new Date()));
  }
  return ctx;
});

/**
 * The context for reading or changing data outside the pages (routes and actions). Anyone with the
 * temporary password still unchanged counts as having no session: the pages make them choose one,
 * and here on the server they do not get through either.
 */
export async function getActiveCtx(): Promise<SessionCtx | null> {
  const ctx = await getCtx();
  return ctx?.mustChangePassword ? null : ctx;
}

/**
 * The context for a Server Action (like getActiveCtx). In the demo it counts towards the limit of
 * 60 actions per minute per IP; above that, the action is refused as if there were no session.
 */
export async function getActionCtx(): Promise<SessionCtx | null> {
  const ctx = await getActiveCtx();
  if (ctx?.kind === "member" && ctx.isDemo && !demoActionLimiter.hit(clientIp(await headers()))) {
    return null;
  }
  return ctx;
}
