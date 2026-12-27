import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins/two-factor";
import { prisma } from "@/server/data/db";
import { appNow } from "@/server/today";
import { inBackground } from "@/server/background";
import { sendEmail } from "@/server/email/send";
import { resetPasswordEmail, toLocale, verificationCodeEmail } from "@/server/email/templates";
import { demoSessions } from "./demo-sessions";
import { ipLimitKey } from "./ip-key";
import {
  clearCodeSends,
  clearLoginFailures,
  releaseLoginAttempt,
  releaseLoginFromIp,
  releaseResetFromIp,
  reserveCodeSend,
  reserveLoginAttempt,
  reserveLoginFromIp,
  reservePasswordReset,
  reserveResetFromIp,
} from "./login-attempts";

// Authentication (docs/SPECIFICATION.md, "Access and accounts"; decided on 29 Oct 2026): email +
// password, mandatory 6-digit code by email (10 min), trust this computer for 30 days, recovery
// through a 1-hour link, 7-day sessions in the database.

/** Our own error codes, translated on the screens (Auth.errors.*). */
export const AUTH_ERRORS = {
  loginLocked: "LOGIN_LOCKED",
  accountDisabled: "ACCOUNT_DISABLED",
  companySuspended: "COMPANY_SUSPENDED",
  tooManyCodes: "TOO_MANY_CODES",
} as const;

const MINUTE = 60;

/**
 * Per-IP limits and per-person code limits turned off: only for the end-to-end tests and only on
 * localhost (every request comes from the same IP and several accounts sign in many times).
 */
const ipRateLimitOff =
  process.env.AUTH_IP_RATE_LIMIT === "off" &&
  (process.env.BETTER_AUTH_URL ?? "").startsWith("http://localhost");
const DAY = 24 * 60 * MINUTE;

/** Who cannot sign in: inactive or anonymised account, suspended or closing company. */
async function assertCanSignIn(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { member: { include: { company: true } } },
  });
  if (!user) throw new APIError("UNAUTHORIZED");
  if (user.isDeveloper) return;
  const member = user.member;
  if (!member || member.status === "INACTIVE" || member.status === "ANONYMIZED") {
    throw new APIError("FORBIDDEN", { code: AUTH_ERRORS.accountDisabled });
  }
  if (member.company.status === "SUSPENDED" || member.company.status === "CLOSING") {
    throw new APIError("FORBIDDEN", { code: AUTH_ERRORS.companySuspended });
  }
}

async function isDemoUser(userId: string) {
  const member = await prisma.member.findUnique({
    where: { userId },
    select: { company: { select: { isDemo: true } } },
  });
  return member?.company.isDemo ?? false;
}

export const auth = betterAuth({
  appName: "Timesheet",
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: process.env.BETTER_AUTH_TRUSTED_ORIGINS?.split(",").filter(Boolean),
  database: prismaAdapter(prisma, { provider: "postgresql" }),

  user: {
    additionalFields: {
      locale: { type: "string", defaultValue: "pt", input: false },
      isDeveloper: { type: "boolean", defaultValue: false, input: false },
      mustChangePassword: { type: "boolean", defaultValue: true, input: false },
    },
  },

  emailAndPassword: {
    enabled: true,
    // Accounts are created by the developer or the admin, never through public sign-up.
    disableSignUp: true,
    minPasswordLength: 8,
    resetPasswordTokenExpiresIn: 60 * MINUTE,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      // Without waiting for the email to be sent: with an account, the response waited for Resend
      // and the timing told which accounts exist. All in the background, including the demo check,
      // which is a database query.
      inBackground("password recovery email", async () => {
        // In the demo no email is sent (docs/ARCHITECTURE.md, rule 8); the screen says the same.
        if (await isDemoUser(user.id)) return;
        const locale = toLocale((user as { locale?: string }).locale);
        await sendEmail(await resetPasswordEmail(user.email, locale, url));
      });
    },
    // Whoever sets the password through the link has already chosen their own: they are no longer
    // invited.
    onPasswordReset: async ({ user }) => {
      // Whoever used up the day's codes knew the password; with the new one, the person can sign in
      // again.
      await clearCodeSends(user.id);
      const member = await prisma.member.findUnique({ where: { userId: user.id } });
      await prisma.$transaction([
        prisma.user.update({
          where: { id: user.id },
          data: { mustChangePassword: false, emailVerified: true },
        }),
        prisma.member.updateMany({
          where: { userId: user.id, status: "INVITED" },
          data: { status: "ACTIVE" },
        }),
        prisma.auditLog.create({
          data: {
            companyId: member?.companyId ?? null,
            actorUserId: user.id,
            entityType: "User",
            entityId: user.id,
            action: "password.reset",
          },
        }),
        // Someone signing in for the first time this way also takes the company out of "Em
        // configuração".
        ...(member
          ? [
              prisma.company.updateMany({
                where: { id: member.companyId, status: "SETUP" },
                data: { status: "ACTIVE" },
              }),
            ]
          : []),
      ]);
    },
  },

  session: {
    expiresIn: 7 * DAY,
    updateAge: DAY,
  },

  rateLimit: {
    // Only the end-to-end tests turn them off (every request comes from the same IP). The limit on
    // failed logins per email (login-attempts.ts) always stays on.
    enabled: !ipRateLimitOff,
    // In the RateLimit table, which belongs to Better Auth alone: it deletes from there whatever
    // has not changed for longer than the longest window here. The app's limits live in
    // AppRateLimit (login-attempts.ts). These rules only apply in the HTTP router, where today only
    // get-session and the recovery link go through (public-endpoints.ts).
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      // No limit: proxy.ts asks for the session from the server itself, so those requests all fell
      // on the same counter and, above 100 per minute in total, people with a session stopped being
      // redirected. Reading the session costs the same as opening an app page, and pages have no
      // limit.
      "/get-session": false,
      // The next three do not act (those addresses give 404 in the router), but they make Better
      // Auth's cleanup wait 15 min in its table.
      "/sign-in/email": { window: 15 * MINUTE, max: 20 },
      // 1 send + 3 resends of the code in 10 minutes.
      "/two-factor/send-otp": { window: 10 * MINUTE, max: 4 },
      "/request-password-reset": { window: 15 * MINUTE, max: 5 },
    },
  },

  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          await assertCanSignIn(session.userId);
        },
        // The person's last sign-in: the company's last activity in the developer panel.
        after: async (session) => {
          await prisma.member.updateMany({
            where: { userId: session.userId },
            // The app's "now" (with APP_TODAY in development), like the rest of the panel.
            data: { lastSeenAt: appNow() },
          });
        },
      },
    },
  },

  // Sign-in limits. The hooks also run when the Server Actions call auth.api.* directly. First the
  // IP, then the email: a refusal by IP does not touch anyone's email counter.
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      const email = (ctx.body as { email?: string } | undefined)?.email;
      if (ctx.path === "/sign-in/email" && email) {
        const ip = requestIpKey(ctx);
        // The attempt reserves its turn before the password is checked.
        if (ip && !(await reserveLoginFromIp(ip))) throw new APIError("TOO_MANY_REQUESTS");
        if (!(await reserveLoginAttempt(email))) {
          if (ip) await releaseLoginFromIp(ip);
          throw new APIError("TOO_MANY_REQUESTS", { code: AUTH_ERRORS.loginLocked });
        }
      }
      if (ctx.path === "/request-password-reset" && email) {
        // Refused, no email is sent; the answer is the same whether or not the account exists.
        const ip = requestIpKey(ctx);
        if (ip && !(await reserveResetFromIp(ip))) throw new APIError("TOO_MANY_REQUESTS");
        if (!(await reservePasswordReset(email))) {
          if (ip) await releaseResetFromIp(ip);
          throw new APIError("TOO_MANY_REQUESTS");
        }
      }
      if (ctx.path === "/two-factor/send-otp") await limitCodeSends(ctx);
    }),
    // Only runs if the before hook did not refuse: both turns (IP and email) were reserved.
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-in/email") return;
      const email = (ctx.body as { email?: string } | undefined)?.email;
      if (!email) return;
      const ip = requestIpKey(ctx);
      const returned = ctx.context.returned;
      if (returned instanceof APIError) {
        // Only wrong passwords count; any other refusal (inactive account, suspended company) gives
        // the reserved turns back.
        if (returned.body?.code !== "INVALID_EMAIL_OR_PASSWORD") {
          await releaseLoginAttempt(email);
          if (ip) await releaseLoginFromIp(ip);
        }
      } else {
        // Correct sign-in: the email's failures stop counting; the IP's stay (otherwise an attacker
        // would clear them with an account of their own), only this one is not counted.
        await clearLoginFailures(email);
        if (ip) await releaseLoginFromIp(ip);
      }
    }),
  },

  plugins: [
    twoFactor({
      issuer: "Timesheet",
      // Codes by email only; no authenticator app or backup codes.
      totpOptions: { disable: true },
      otpOptions: {
        period: 10,
        digits: 6,
        allowedAttempts: 5,
        storeOTP: "hashed",
        sendOTP: async ({ user, otp }) => {
          const locale = toLocale((user as { locale?: string }).locale);
          await sendEmail(await verificationCodeEmail(user.email, locale, otp));
        },
      },
      trustDeviceMaxAge: 30 * DAY,
      twoFactorCookieMaxAge: 10 * MINUTE,
    }),
    demoSessions(),
    // It has to be the last one: it writes the cookies when authentication runs in Server Actions.
    nextCookies(),
  ],
});

export type Auth = typeof auth;

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

/**
 * The digest of the requester's IP (ip-key.ts), or null: without an IP or with the per-IP limits
 * turned off.
 */
function requestIpKey(ctx: HookContext): string | null {
  if (ipRateLimitOff) return null;
  return ipLimitKey(ctx.headers, ctx.context.secret);
}

/**
 * Codes per person: each sign-in has its own code with 5 attempts, so the ceiling has to be per
 * person, counting the sign-in send and the resends. It is checked before Better Auth creates the
 * code: a refused send gives no new attempts.
 */
async function limitCodeSends(ctx: HookContext) {
  // The app only sends codes to people in the middle of a sign-in; never to someone with a session.
  if (await getSessionFromCtx(ctx)) throw new APIError("FORBIDDEN");
  if (ipRateLimitOff) return;
  // The person in the middle of a sign-in, read the way Better Auth reads it (over https the cookie
  // has a prefix).
  const cookie = ctx.context.createAuthCookie("two_factor");
  const signed = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
  if (!signed) return; // Better Auth refuses next (invalid cookie)
  const pending = await ctx.context.internalAdapter.findVerificationValue(signed);
  if (!pending?.value) return;
  if (!(await reserveCodeSend(pending.value))) {
    throw new APIError("TOO_MANY_REQUESTS", { code: AUTH_ERRORS.tooManyCodes });
  }
}
