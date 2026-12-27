import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";
import { prisma } from "@/server/data/db";

// Demo visitors' sessions (Phase 11 decisions): a normal session as one of the people in the
// visitor's copy, without a password. Only the server can request it (serverOnly: it does not exist
// as an address under /api/auth), and only for people in a demo copy.

export const demoSessions = () =>
  ({
    id: "demo-sessions",
    endpoints: {
      signInDemoVisitor: createAuthEndpoint.serverOnly(
        { method: "POST", body: z.object({ userId: z.string().min(1) }) },
        async (ctx) => {
          const member = await prisma.member.findUnique({
            where: { userId: ctx.body.userId },
            select: { company: { select: { isDemo: true } } },
          });
          if (!member?.company.isDemo) throw new APIError("FORBIDDEN");
          const user = await ctx.context.internalAdapter.findUserById(ctx.body.userId);
          if (!user) throw new APIError("FORBIDDEN");
          const session = await ctx.context.internalAdapter.createSession(user.id);
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ ok: true });
        },
      ),
    },
  }) satisfies BetterAuthPlugin;
