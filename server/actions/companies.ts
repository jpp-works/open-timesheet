"use server";

import { randomUUID } from "node:crypto";
import { createTranslator } from "next-intl";
import * as z from "zod";
import { MESSAGES } from "@/i18n/messages";
import { getPathname } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { addDays, yearOf } from "@/lib/dates";
import { newCompanySchema } from "@/lib/schemas/companies";
import { auth } from "@/server/auth/better-auth";
import { checkStepUpCode, issueStepUpCode, type StepUpAction } from "@/server/auth/step-up";
import type { DeveloperCtx } from "@/server/auth/context";
import { getActionCtx } from "@/server/auth/session";
import { temporaryPassword } from "@/server/auth/temporary-password";
import { prisma } from "@/server/data/db";
import { sendEmail } from "@/server/email/send";
import { actionCodeEmail, companyAdminEmail } from "@/server/email/templates";
import { appNow, appToday } from "@/server/today";

// Developer panel (Developer.dc.html; Phase 8 decisions): creating companies with their first admin
// and resending the invitation. Developer only; it works outside the scope of a company (it creates
// it), so it uses the general client, always with the id of the company in question. Each action
// goes to that company's audit log.

export type CompanyError =
  | "invalidInput"
  | "emailTaken"
  | "notSetup"
  | "noAdmin"
  | "notFound"
  | "invalidState"
  | "confirmMismatch"
  | "wrongCode"
  | "noCode"
  | "tooManyAttempts"
  | "demo"
  | "forbidden"
  | "generic";

export type CompanyResult = { ok: true; id: string } | { ok: false; error: CompanyError };

async function developerCtx(): Promise<DeveloperCtx | null> {
  // With the temporary password still unchanged, same as no session (getActionCtx).
  const ctx = await getActionCtx();
  return ctx?.kind === "developer" ? ctx : null;
}

function signInUrl(locale: AppLocale) {
  return `${process.env.BETTER_AUTH_URL ?? ""}${getPathname({ href: "/entrar", locale })}`;
}

/** Absence types and internal activities of a new company (removable, except Férias). */
const ABSENCE_TYPES = ["dayOff", "sick", "bereavement", "parental", "externalTraining"] as const;
const ACTIVITIES = ["training", "nonBillable"] as const;

async function newCredential() {
  const password = temporaryPassword();
  const hash = await (await auth.$context).password.hash(password);
  return { password, hash };
}

/** New company "Em configuração", with the default settings and the first admin. */
export async function createCompanyAction(input: unknown): Promise<CompanyResult> {
  const ctx = await developerCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  const parsed = newCompanySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const { companyName, adminName, adminEmail } = parsed.data;
  const taken = await prisma.user.findFirst({
    where: { email: { equals: adminEmail, mode: "insensitive" } },
    select: { id: true },
  });
  if (taken) return { ok: false, error: "emailTaken" };

  const t = createTranslator({
    locale: ctx.locale,
    messages: MESSAGES[ctx.locale],
    namespace: "Developer.defaults",
  });
  const today = appToday();
  const userId = randomUUID();
  const { password, hash } = await newCredential();

  const company = await prisma.$transaction(async (tx) => {
    const created = await tx.company.create({
      data: { name: companyName, status: "SETUP", settings: { create: {} } },
    });
    const companyId = created.id;
    // The initial working time applies "since forever": any week, even before the company was
    // created (grid arrows), has defined hours. Later changes have an effective date.
    await tx.scheduleChange.create({
      data: { companyId, weeklyHoursTenths: 400, effectiveFrom: new Date("2000-01-01T00:00:00Z") },
    });
    await tx.absenceType.create({
      data: { companyId, name: t("vacation"), systemKey: "VACATION" },
    });
    await tx.absenceType.createMany({
      data: ABSENCE_TYPES.map((key) => ({ companyId, name: t(key) })),
    });
    await tx.internalActivity.createMany({
      data: ACTIVITIES.map((key) => ({ companyId, name: t(key) })),
    });
    await tx.user.create({
      data: {
        id: userId,
        name: adminName,
        email: adminEmail,
        emailVerified: false,
        mustChangePassword: true,
        locale: ctx.locale,
      },
    });
    await tx.account.create({
      data: {
        id: randomUUID(),
        accountId: userId,
        providerId: "credential",
        userId,
        password: hash,
      },
    });
    const admin = await tx.member.create({
      data: {
        companyId,
        userId,
        jobTitle: t("adminRole"),
        access: "ADMIN",
        baseRateCents: 0,
        vacationBaseDays: 22,
        status: "INVITED",
      },
    });
    await tx.vacationBalance.create({
      data: {
        companyId,
        memberId: admin.id,
        year: yearOf(today),
        baseDays: 22,
        carriedOverDays: 0,
      },
    });
    await tx.auditLog.create({
      data: {
        companyId,
        actorUserId: ctx.userId,
        entityType: "Company",
        entityId: companyId,
        action: "company.created",
        after: { name: companyName, admin: { name: adminName, email: adminEmail } },
      },
    });
    return created;
  });

  await sendEmail(
    await companyAdminEmail(adminEmail, ctx.locale, {
      company: companyName,
      temporaryPassword: password,
      signInUrl: signInUrl(ctx.locale),
    }),
  );
  return { ok: true, id: company.id };
}

/** Resend invitation: new temporary password for the admin who has not signed in yet. */
export async function resendAdminInviteAction(input: unknown): Promise<CompanyResult> {
  const ctx = await developerCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  const parsed = z.object({ companyId: z.string().min(1) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const company = await prisma.company.findUnique({
    where: { id: parsed.data.companyId },
    include: {
      members: {
        where: { access: "ADMIN", status: "INVITED" },
        orderBy: { createdAt: "asc" },
        include: { user: true },
      },
    },
  });
  if (!company) return { ok: false, error: "notFound" };
  if (company.status !== "SETUP") return { ok: false, error: "notSetup" };
  const admin = company.members[0];
  if (!admin) return { ok: false, error: "noAdmin" };

  const { password, hash } = await newCredential();
  await prisma.$transaction(async (tx) => {
    const updated = await tx.account.updateMany({
      where: { userId: admin.userId, providerId: "credential" },
      data: { password: hash },
    });
    if (updated.count === 0) {
      await tx.account.create({
        data: {
          id: randomUUID(),
          accountId: admin.userId,
          providerId: "credential",
          userId: admin.userId,
          password: hash,
        },
      });
    }
    await tx.user.update({ where: { id: admin.userId }, data: { mustChangePassword: true } });
    await tx.session.deleteMany({ where: { userId: admin.userId } });
    await tx.auditLog.create({
      data: {
        companyId: company.id,
        actorUserId: ctx.userId,
        entityType: "Member",
        entityId: admin.id,
        action: "company.adminInviteResent",
      },
    });
  });
  const locale = (admin.user.locale === "en" ? "en" : "pt") as AppLocale;
  await sendEmail(
    await companyAdminEmail(admin.user.email, locale, {
      company: company.name,
      temporaryPassword: password,
      signInUrl: signInUrl(locale),
    }),
  );
  return { ok: true, id: company.id };
}

/** Days until the closed company is deleted (Phase 8 decisions). */
const DELETION_DAYS = 30;

const idSchema = z.object({ companyId: z.string().min(1) });

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** Ends the sessions of everyone in the company (suspend and close). */
async function endSessions(tx: Tx, companyId: string) {
  const members = await tx.member.findMany({ where: { companyId }, select: { userId: true } });
  await tx.session.deleteMany({ where: { userId: { in: members.map((m) => m.userId) } } });
}

// The code comes as it was typed; a wrong format counts as a wrong code.
const codeSchema = idSchema.extend({ code: z.string().max(20) });

/** The company and the typed code (suspend and reactivate). */
async function companyFor(input: unknown) {
  const parsed = codeSchema.safeParse(input);
  if (!parsed.success) return null;
  const company = await prisma.company.findUnique({ where: { id: parsed.data.companyId } });
  return company && { company, code: parsed.data.code };
}

/** In which states each action can happen. */
const allowed: Record<StepUpAction, (status: string) => boolean> = {
  suspend: (s) => s === "ACTIVE" || s === "SETUP",
  reactivate: (s) => s === "SUSPENDED" || s === "CLOSING",
  close: (s) => s !== "CLOSING",
};

/** The email code for this action and company; null if it is right (and it is used up). */
async function codeError(
  ctx: DeveloperCtx,
  action: StepUpAction,
  companyId: string,
  code: string,
): Promise<CompanyError | null> {
  const result = await checkStepUpCode(prisma, ctx.userId, action, companyId, code);
  return result === "ok" ? null : result;
}

/**
 * Request the emailed code before suspending, reactivating or closing (decided on 6 Nov 2026). It
 * goes to the developer's email, in their language; a new request cancels the previous one.
 */
export async function requestCompanyCodeAction(input: unknown): Promise<CompanyResult> {
  const ctx = await developerCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  const parsed = idSchema
    .extend({ action: z.enum(["suspend", "reactivate", "close"]) })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const company = await prisma.company.findUnique({ where: { id: parsed.data.companyId } });
  if (!company) return { ok: false, error: "notFound" };
  if (company.isDemo) return { ok: false, error: "demo" };
  if (!allowed[parsed.data.action](company.status)) return { ok: false, error: "invalidState" };
  const code = await issueStepUpCode(prisma, ctx.userId, parsed.data.action, company.id);
  await sendEmail(
    await actionCodeEmail(ctx.email, ctx.locale, code, {
      action: parsed.data.action,
      company: company.name,
    }),
  );
  return { ok: true, id: company.id };
}

/** Suspend: nobody in the company can sign in; the data stays stored. */
export async function suspendCompanyAction(input: unknown): Promise<CompanyResult> {
  const ctx = await developerCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  const found = await companyFor(input);
  if (!found) return { ok: false, error: "notFound" };
  const { company, code } = found;
  if (company.isDemo) return { ok: false, error: "demo" };
  if (!allowed.suspend(company.status)) return { ok: false, error: "invalidState" };
  const wrong = await codeError(ctx, "suspend", company.id, code);
  if (wrong) return { ok: false, error: wrong };
  await prisma.$transaction(async (tx) => {
    await tx.company.update({
      where: { id: company.id },
      data: { status: "SUSPENDED", suspendedAt: appNow() },
    });
    await endSessions(tx, company.id);
    await tx.auditLog.create({
      data: {
        companyId: company.id,
        actorUserId: ctx.userId,
        entityType: "Company",
        entityId: company.id,
        action: "company.suspended",
        before: { status: company.status },
        after: { status: "SUSPENDED" },
      },
    });
  });
  return { ok: true, id: company.id };
}

/** Reactivate: goes back to active if someone has already signed in; otherwise, to being set up. */
export async function reactivateCompanyAction(input: unknown): Promise<CompanyResult> {
  const ctx = await developerCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  const found = await companyFor(input);
  if (!found) return { ok: false, error: "notFound" };
  const { company, code } = found;
  if (!allowed.reactivate(company.status)) return { ok: false, error: "invalidState" };
  const wrong = await codeError(ctx, "reactivate", company.id, code);
  if (wrong) return { ok: false, error: wrong };
  const entered = await prisma.member.count({
    where: { companyId: company.id, status: "ACTIVE" },
  });
  const status = entered > 0 ? "ACTIVE" : "SETUP";
  await prisma.$transaction([
    prisma.company.update({
      where: { id: company.id },
      data: { status, suspendedAt: null, deletionScheduledAt: null },
    }),
    prisma.auditLog.create({
      data: {
        companyId: company.id,
        actorUserId: ctx.userId,
        entityType: "Company",
        entityId: company.id,
        action: "company.reactivated",
        before: { status: company.status },
        after: { status },
      },
    }),
  ]);
  return { ok: true, id: company.id };
}

/** Close: with the name as confirmation; the data is deleted 30 days later. */
export async function closeCompanyAction(input: unknown): Promise<CompanyResult> {
  const ctx = await developerCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  const parsed = codeSchema.extend({ confirmName: z.string() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const company = await prisma.company.findUnique({ where: { id: parsed.data.companyId } });
  if (!company) return { ok: false, error: "notFound" };
  if (company.isDemo) return { ok: false, error: "demo" };
  if (company.status === "CLOSING") return { ok: false, error: "invalidState" };
  if (parsed.data.confirmName.trim() !== company.name) {
    return { ok: false, error: "confirmMismatch" };
  }
  const wrong = await codeError(ctx, "close", company.id, parsed.data.code);
  if (wrong) return { ok: false, error: wrong };
  const deletionScheduledAt = new Date(`${addDays(appToday(), DELETION_DAYS)}T00:00:00Z`);
  await prisma.$transaction(async (tx) => {
    await tx.company.update({
      where: { id: company.id },
      data: { status: "CLOSING", deletionScheduledAt },
    });
    await endSessions(tx, company.id);
    await tx.auditLog.create({
      data: {
        companyId: company.id,
        actorUserId: ctx.userId,
        entityType: "Company",
        entityId: company.id,
        action: "company.closed",
        before: { status: company.status },
        after: { status: "CLOSING", deletionScheduledAt: deletionScheduledAt.toISOString() },
      },
    });
  });
  return { ok: true, id: company.id };
}
