"use server";

import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import * as z from "zod";
import { ownWeeklyOn, parseHours } from "@/lib/calc";
import { yearOf, type IsoDate } from "@/lib/dates";
import { MAX_WEEKLY_HOURS, memberSchema, parseEuros } from "@/lib/schemas/members";
import { getPathname } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { auth } from "@/server/auth/better-auth";
import { ctxCan, type MemberCtx } from "@/server/auth/context";
import { getActionCtx } from "@/server/auth/session";
import { temporaryPassword } from "@/server/auth/temporary-password";
import { audit, changes } from "@/server/data/audit";
import { forCompany, prisma } from "@/server/data/db";
import type { ScopedDb } from "@/server/data/scoped";
import { sendEmail } from "@/server/email/send";
import { invitationEmail, temporaryPasswordEmail } from "@/server/email/templates";
import { appToday } from "@/server/today";

// Management › Users (Gestao.dc.html): creating and editing people. Admin only. Each write goes to
// the audit log. The authentication account (User, Account) does not belong to a company and is
// written with the general client; everything else with the client scoped to the session's company.

export type MemberError =
  | "invalidInput"
  | "emailTaken"
  | "stillPm"
  | "lastAdmin"
  | "self"
  | "scheduleLocked"
  | "scheduleUnchanged"
  | "demoDisabled"
  | "notFound"
  | "generic";

export type MemberResult = { ok: true; id: string } | { ok: false; error: MemberError };

const day = (date: IsoDate) => new Date(`${date}T00:00:00Z`);
const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);

async function adminCtx(): Promise<MemberCtx | null> {
  const ctx = await getActionCtx();
  if (!ctx || ctx.kind !== "member" || !ctxCan(ctx, "members.manage")) return null;
  return ctx;
}

/** The link to the sign-in screen, in the email's language. */
function signInUrl(locale: AppLocale) {
  return `${process.env.BETTER_AUTH_URL ?? ""}${getPathname({ href: "/entrar", locale })}`;
}

/** Is there another active admin besides this person? */
async function otherActiveAdmin(db: ScopedDb, memberId: string) {
  return (
    (await db.member.count({
      where: { access: "ADMIN", status: "ACTIVE", id: { not: memberId } },
    })) > 0
  );
}

const saveSchema = memberSchema.extend({
  id: z.string().min(1).optional(),
  /**
   * false when the admin touched neither the weekly hours nor the date: the working time stays as
   * it is, including a change already scheduled.
   */
  scheduleTouched: z.boolean().optional(),
  /**
   * false when the admin did not touch the carried-over days: the saved ones stay, including those
   * from the year close.
   */
  carriedTouched: z.boolean().optional(),
});

/** Create (with an email invitation) or edit a person. */
export async function saveMemberAction(input: unknown): Promise<MemberResult> {
  const ctx = await adminCtx();
  if (!ctx) return { ok: false, error: "generic" };
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const values = parsed.data;
  const db = forCompany(ctx.companyId);
  const today = appToday();
  const weekly =
    values.weeklyHours.trim() === "" ? null : parseHours(values.weeklyHours, MAX_WEEKLY_HOURS);
  const weeklyTenths = weekly && weekly.ok ? weekly.tenths : null;
  const baseRateCents = parseEuros(values.baseRate)!;

  // The email is unique across the whole platform (one person, one company).
  const taken = await prisma.user.findUnique({ where: { email: values.email } });

  if (!values.id) {
    // In the demo no real accounts are created (docs/ARCHITECTURE.md, rule 8).
    if (ctx.isDemo) return { ok: false, error: "demoDisabled" };
    if (taken) return { ok: false, error: "emailTaken" };
    return createMember(ctx, db, values, { weeklyTenths, baseRateCents, today });
  }

  const member = await db.member.findFirst({
    where: { id: values.id },
    include: {
      user: true,
      vacationBalances: { where: { year: yearOf(today) } },
      _count: { select: { managedProjects: true } },
    },
  });
  if (!member || member.status === "ANONYMIZED") return { ok: false, error: "notFound" };
  // In the demo the email does not change: "email already exists" would tell passers-by that this
  // person has an account on the platform.
  if (ctx.isDemo && values.email !== member.user.email) return { ok: false, error: "demoDisabled" };
  if (taken && taken.id !== member.userId) return { ok: false, error: "emailTaken" };

  // Safeguards (Phase 6 decisions).
  const losesPm = values.access === "USER" && member.access !== "USER";
  if (losesPm && member._count.managedProjects > 0) return { ok: false, error: "stillPm" };
  const deactivating = !values.active && member.status !== "INACTIVE";
  if (deactivating && member.id === ctx.memberId) return { ok: false, error: "self" };
  const leavesAdmins =
    member.access === "ADMIN" &&
    member.status === "ACTIVE" &&
    (values.access !== "ADMIN" || !values.active);
  if (leavesAdmins && !(await otherActiveAdmin(db, member.id))) {
    return { ok: false, error: "lastAdmin" };
  }

  // Working time: a new one counts from the given Monday, if it does not affect weeks already
  // submitted. Empty = company working time.
  const own = await db.scheduleChange.findMany({ where: { memberId: member.id } });
  const toSchedule = (s: (typeof own)[number]) => ({
    weeklyHoursTenths: s.weeklyHoursTenths,
    effectiveFrom: toIso(s.effectiveFrom),
  });
  // The person's own working time is compared (null = follows the company), not the hours: empty
  // goes back to following the company even if the hours are the same.
  const ownSchedules = own.map(toSchedule);
  const current = ownWeeklyOn(values.weeklyFrom, ownSchedules);
  const touched = values.scheduleTouched !== false;
  const wanted = touched ? weeklyTenths : current;
  const scheduleChanges = wanted !== current;
  // Asked for another working time (different from today's, which is what the panel shows), but on
  // that date it is already that one: says so instead of "updated" without changing anything (6 Nov
  // 2026 trial).
  const now = ownWeeklyOn(today, ownSchedules);
  if (touched && !scheduleChanges && wanted !== now) {
    return { ok: false, error: "scheduleUnchanged" };
  }
  if (scheduleChanges) {
    const submitted = await db.timesheetWeek.count({
      where: {
        memberId: member.id,
        submittedAt: { not: null },
        weekStart: { gte: day(values.weeklyFrom) },
      },
    });
    if (submitted > 0) return { ok: false, error: "scheduleLocked" };
  }

  const status =
    values.active && member.status === "INACTIVE"
      ? member.user.mustChangePassword
        ? ("INVITED" as const)
        : ("ACTIVE" as const)
      : !values.active
        ? ("INACTIVE" as const)
        : member.status;
  const balance = member.vacationBalances[0];
  const carriedTouched = values.carriedTouched !== false;
  const carriedOverDays = carriedTouched
    ? Number(values.carriedOverDays)
    : (balance?.carriedOverDays ?? 0);

  const before = {
    name: member.user.name,
    email: member.user.email,
    jobTitle: member.jobTitle,
    access: member.access,
    baseRateCents: member.baseRateCents,
    vacationBaseDays: member.vacationBaseDays,
    carriedOverDays: balance?.carriedOverDays ?? 0,
    weeklyTenths: current,
    status: member.status,
  };
  const after = {
    name: values.name,
    email: values.email,
    jobTitle: values.jobTitle,
    access: values.access,
    baseRateCents,
    vacationBaseDays: Number(values.vacationBaseDays),
    carriedOverDays,
    weeklyTenths: wanted,
    status,
  };
  const diff = changes(before, after);
  if (!diff.changed) return { ok: true, id: member.id };

  await prisma.user.update({
    where: { id: member.userId },
    data: { name: values.name, email: values.email },
  });
  await db.$transaction(async (tx) => {
    await tx.member.update({
      where: { id: member.id },
      data: {
        jobTitle: values.jobTitle,
        access: values.access,
        baseRateCents,
        vacationBaseDays: after.vacationBaseDays,
        status,
      },
    });
    // Read again after the lock on the person (the update above): the year close may have created
    // the record meanwhile.
    const year = yearOf(today);
    const existing = await tx.vacationBalance.findFirst({ where: { memberId: member.id, year } });
    if (existing) {
      await tx.vacationBalance.updateMany({
        where: { memberId: member.id, year },
        data: { baseDays: after.vacationBaseDays, ...(carriedTouched && { carriedOverDays }) },
      });
    } else {
      await tx.vacationBalance.create({
        data: {
          companyId: ctx.companyId,
          memberId: member.id,
          year,
          baseDays: after.vacationBaseDays,
          carriedOverDays,
        },
      });
    }
    if (scheduleChanges) {
      // A new working time on the same Monday as another replaces it (both used to stay and either
      // could count).
      await tx.scheduleChange.deleteMany({
        where: { memberId: member.id, effectiveFrom: day(values.weeklyFrom) },
      });
      await tx.scheduleChange.create({
        data: {
          companyId: ctx.companyId,
          memberId: member.id,
          weeklyHoursTenths: wanted,
          effectiveFrom: day(values.weeklyFrom),
        },
      });
    }
    await audit(tx, ctx, {
      entityType: "Member",
      entityId: member.id,
      action: "member.updated",
      before: diff.before,
      after: {
        ...(diff.after as object),
        ...(scheduleChanges && { weeklyFrom: values.weeklyFrom }),
      },
    });
  });
  // Deactivating ends the open sessions.
  if (status === "INACTIVE" && member.status !== "INACTIVE") {
    await prisma.session.deleteMany({ where: { userId: member.userId } });
  }
  return { ok: true, id: member.id };
}

async function createMember(
  ctx: MemberCtx,
  db: ScopedDb,
  values: z.infer<typeof saveSchema>,
  extra: { weeklyTenths: number | null; baseRateCents: number; today: IsoDate },
): Promise<MemberResult> {
  const password = temporaryPassword();
  const hash = await (await auth.$context).password.hash(password);
  const userId = randomUUID();
  const vacationBaseDays = Number(values.vacationBaseDays);

  await prisma.user.create({
    data: {
      id: userId,
      name: values.name,
      email: values.email,
      emailVerified: false,
      mustChangePassword: true,
      locale: ctx.locale,
    },
  });
  await prisma.account.create({
    data: {
      id: randomUUID(),
      accountId: userId,
      providerId: "credential",
      userId,
      password: hash,
    },
  });
  const member = await db.$transaction(async (tx) => {
    const created = await tx.member.create({
      data: {
        companyId: ctx.companyId,
        userId,
        jobTitle: values.jobTitle,
        access: values.access,
        baseRateCents: extra.baseRateCents,
        vacationBaseDays,
        status: "INVITED",
      },
    });
    await tx.vacationBalance.create({
      data: {
        companyId: ctx.companyId,
        memberId: created.id,
        year: yearOf(extra.today),
        baseDays: vacationBaseDays,
        carriedOverDays: Number(values.carriedOverDays),
      },
    });
    if (extra.weeklyTenths !== null) {
      await tx.scheduleChange.create({
        data: {
          companyId: ctx.companyId,
          memberId: created.id,
          weeklyHoursTenths: extra.weeklyTenths,
          effectiveFrom: day(values.weeklyFrom),
        },
      });
    }
    await audit(tx, ctx, {
      entityType: "Member",
      entityId: created.id,
      action: "member.created",
      after: {
        name: values.name,
        email: values.email,
        jobTitle: values.jobTitle,
        access: values.access,
        baseRateCents: extra.baseRateCents,
        vacationBaseDays,
        weeklyTenths: extra.weeklyTenths,
        ...(extra.weeklyTenths !== null && { weeklyFrom: values.weeklyFrom }),
      },
    });
    return created;
  });

  await sendEmail(
    await invitationEmail(values.email, ctx.locale, {
      company: ctx.companyName,
      inviter: ctx.name,
      temporaryPassword: password,
      signInUrl: signInUrl(ctx.locale),
    }),
  );
  return { ok: true, id: member.id };
}

export type AccountResult =
  | { ok: true; label?: string }
  | { ok: false; error: MemberError | "confirmMismatch" | "notInactive" };

/**
 * Reset password: a new temporary password, by email; the person chooses their own on the next
 * access and the open sessions end. Turned off in the demo.
 */
export async function resetMemberPasswordAction(input: unknown): Promise<AccountResult> {
  const ctx = await adminCtx();
  const parsed = z.object({ id: z.string().min(1) }).safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  if (ctx.isDemo) return { ok: false, error: "demoDisabled" };
  const db = forCompany(ctx.companyId);
  const member = await db.member.findFirst({
    where: { id: parsed.data.id, status: { in: ["ACTIVE", "INVITED"] } },
    include: { user: true },
  });
  if (!member) return { ok: false, error: "notFound" };

  const password = temporaryPassword();
  const hash = await (await auth.$context).password.hash(password);
  const updated = await prisma.account.updateMany({
    where: { userId: member.userId, providerId: "credential" },
    data: { password: hash },
  });
  // No credential (account created some other way): creates it.
  if (updated.count === 0) {
    await prisma.account.create({
      data: {
        id: randomUUID(),
        accountId: member.userId,
        providerId: "credential",
        userId: member.userId,
        password: hash,
      },
    });
  }
  await prisma.user.update({ where: { id: member.userId }, data: { mustChangePassword: true } });
  await prisma.session.deleteMany({ where: { userId: member.userId } });
  await audit(db, ctx, {
    entityType: "Member",
    entityId: member.id,
    action: "member.passwordReset",
  });
  await sendEmail(
    await temporaryPasswordEmail(member.user.email, ctx.locale, {
      inviter: ctx.name,
      temporaryPassword: password,
      signInUrl: signInUrl(ctx.locale),
    }),
  );
  return { ok: true };
}

/**
 * Anonymise (GDPR): only a deactivated account, with the name typed as confirmation. The name
 * becomes "Ex-colaborador N" and the email an address without data; the hours and costs stay in the
 * projects. It cannot be undone. The audit log does not keep the erased data.
 */
export async function anonymizeMemberAction(input: unknown): Promise<AccountResult> {
  const ctx = await adminCtx();
  const parsed = z.object({ id: z.string().min(1), confirmName: z.string() }).safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  const db = forCompany(ctx.companyId);
  const member = await db.member.findFirst({
    where: { id: parsed.data.id },
    include: { user: true },
  });
  if (!member || member.status === "ANONYMIZED") return { ok: false, error: "notFound" };
  if (member.status !== "INACTIVE") return { ok: false, error: "notInactive" };
  if (parsed.data.confirmName.trim() !== member.user.name) {
    return { ok: false, error: "confirmMismatch" };
  }

  const n = (await db.member.count({ where: { status: "ANONYMIZED" } })) + 1;
  const label = `Ex-colaborador ${n}`;
  await prisma.user.update({
    where: { id: member.userId },
    data: { name: label, email: `anonimizado-${member.id}@anonimizado.invalid`, image: null },
  });
  await prisma.account.deleteMany({ where: { userId: member.userId } });
  await prisma.session.deleteMany({ where: { userId: member.userId } });
  await db.member.update({
    where: { id: member.id },
    data: {
      status: "ANONYMIZED",
      anonymizedAt: new Date(),
      jobTitle: "",
      notificationEmails: false,
    },
  });
  // The audit log also stops keeping this person's name and email.
  const personal = ["name", "email"];
  const strip = (value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? (Object.fromEntries(
          Object.entries(value).filter(([key]) => !personal.includes(key)),
        ) as Prisma.InputJsonValue)
      : undefined;
  const history = await db.auditLog.findMany({
    where: { entityType: "Member", entityId: member.id },
  });
  // Every email the person has had (the current one and those in the audit log), read before
  // cleaning.
  const emailOf = (value: unknown) =>
    value && typeof value === "object" && "email" in value && typeof value.email === "string"
      ? [value.email.toLowerCase()]
      : [];
  const emails = new Set([
    member.user.email.toLowerCase(),
    ...history.flatMap((entry) => [...emailOf(entry.before), ...emailOf(entry.after)]),
  ]);
  for (const entry of history) {
    await db.auditLog.update({
      where: { id: entry.id },
      data: { before: strip(entry.before), after: strip(entry.after) },
    });
  }
  // The initial admin is also in the record of the company's creation: their name and email are
  // removed, the rest stays.
  const created = await db.auditLog.findMany({
    where: { entityType: "Company", action: "company.created" },
  });
  for (const entry of created) {
    const after = entry.after as { admin?: unknown } | null;
    const admin = after?.admin;
    if (!emailOf(admin).some((email) => emails.has(email))) continue;
    await db.auditLog.update({
      where: { id: entry.id },
      data: { after: { ...after, admin: strip(admin) } as Prisma.InputJsonValue },
    });
  }
  await audit(db, ctx, {
    entityType: "Member",
    entityId: member.id,
    action: "member.anonymized",
    before: { status: "INACTIVE" },
    after: { status: "ANONYMIZED", name: label },
  });
  return { ok: true, label };
}
