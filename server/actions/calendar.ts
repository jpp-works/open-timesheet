"use server";

import * as z from "zod";
import { isoDate, nationalHolidays, yearOf } from "@/lib/dates";
import { calendarDaySchema, catalogNameSchema } from "@/lib/schemas/calendar";
import { ctxCan, type MemberCtx } from "@/server/auth/context";
import { getActionCtx } from "@/server/auth/session";
import { audit } from "@/server/data/audit";
import { forCompany } from "@/server/data/db";
import { appToday } from "@/server/today";

// Management › Calendar and absences (Gestao.dc.html), admin only. The lists save at once (Phase 6
// decisions). Removing archives: the day stops blocking the grid and the type or activity leaves
// the menu, but old records stay. Everything goes to the audit log.

export type CalendarError =
  | "invalidInput"
  | "dateTaken"
  | "dateHasRecords"
  | "nameTaken"
  | "systemType"
  | "notFound"
  | "forbidden";

export type CalendarResult = { ok: true } | { ok: false; error: CalendarError };

/** Who has vacation on the company day that was going to be set. */
export type VacationOnDay = { memberId: string; name: string; status: "APPROVED" | "SUBMITTED" };

export type AddCalendarDayResult =
  CalendarResult | { ok: false; error: "dateHasVacation"; vacations: VacationOnDay[] };

async function adminCtx(): Promise<MemberCtx | null> {
  const ctx = await getActionCtx();
  if (!ctx || ctx.kind !== "member" || !ctxCan(ctx, "calendar.manage")) return null;
  return ctx;
}

const idSchema = z.object({ id: z.string().min(1) });
const sameName = (a: string, b: string) => a.toLocaleLowerCase("pt") === b.toLocaleLowerCase("pt");

/** Municipal holiday (repeats every year) or company day (only on that date). */
export async function addCalendarDayAction(input: unknown): Promise<AddCalendarDayResult> {
  const ctx = await adminCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  const parsed = calendarDaySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const { date, name, type } = parsed.data;
  const db = forCompany(ctx.companyId);

  // It cannot coincide with another day set in that year.
  const year = yearOf(date);
  const existing = await db.calendarDay.findMany({ where: { archivedAt: null } });
  const taken = new Set([
    ...nationalHolidays(year).map((h) => h.date),
    ...existing.filter((d) => d.type === "MUNICIPAL").map((d) => isoDate(year, d.month!, d.day!)),
    ...existing.filter((d) => d.type === "COMPANY").map((d) => d.date!.toISOString().slice(0, 10)),
  ]);
  if (taken.has(date)) return { ok: false, error: "dateTaken" };

  // A day where someone already has hours, absences or vacation cannot be set (decided on 13 Nov
  // 2026): the day became blocked with hours inside it. A municipal holiday repeats every year, so
  // the same date is checked in every year with possible records.
  const [, m, d] = date.split("-").map(Number);
  const dates =
    type === "MUNICIPAL"
      ? Array.from({ length: 21 }, (_, i) => isoDate(year - 10 + i, m, d)).filter(
          (iso) => Number(iso.slice(5, 7)) === m,
        )
      : [date];
  const onDates = { date: { in: dates.map((iso) => new Date(`${iso}T00:00:00Z`)) } };
  // Refused or cancelled absences (vacation withdrawn or unlocked) no longer count.
  const [entries, absences, vacations] = await Promise.all([
    db.timeEntry.count({ where: { ...onDates, hoursTenths: { gt: 0 } } }),
    db.absence.count({
      where: {
        ...onDates,
        hoursTenths: { gt: 0 },
        status: { in: ["DRAFT", "SUBMITTED", "APPROVED"] },
        absenceType: { OR: [{ systemKey: null }, { systemKey: { not: "VACATION" } }] },
      },
    }),
    db.absence.findMany({
      where: {
        ...onDates,
        hoursTenths: { gt: 0 },
        status: { in: ["SUBMITTED", "APPROVED"] },
        absenceType: { systemKey: "VACATION" },
      },
      select: {
        memberId: true,
        status: true,
        member: { select: { user: { select: { name: true } } } },
      },
    }),
  ]);
  if (entries + absences + vacations.length > 0) {
    // Only vacation on a company day from this year on: says who has it, so the admin can unlock it
    // (if approved) or decide it (if pending) and set the day afterwards.
    if (entries + absences === 0 && type === "COMPANY" && year >= yearOf(appToday())) {
      return {
        ok: false,
        error: "dateHasVacation",
        vacations: vacations
          .map((v) => ({
            memberId: v.memberId,
            name: v.member.user.name,
            status: v.status as VacationOnDay["status"],
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    }
    return { ok: false, error: "dateHasRecords" };
  }

  const [, month, day] = date.split("-").map(Number);
  const created = await db.calendarDay.create({
    data:
      type === "MUNICIPAL"
        ? { companyId: ctx.companyId, type, name, month, day }
        : { companyId: ctx.companyId, type, name, date: new Date(`${date}T00:00:00Z`) },
  });
  await audit(db, ctx, {
    entityType: "CalendarDay",
    entityId: created.id,
    action: "calendarDay.created",
    after: { type, name, date },
  });
  return { ok: true };
}

export async function removeCalendarDayAction(input: unknown): Promise<CalendarResult> {
  const ctx = await adminCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const db = forCompany(ctx.companyId);
  const day = await db.calendarDay.findFirst({ where: { id: parsed.data.id, archivedAt: null } });
  if (!day) return { ok: false, error: "notFound" };
  await db.calendarDay.update({ where: { id: day.id }, data: { archivedAt: new Date() } });
  await audit(db, ctx, {
    entityType: "CalendarDay",
    entityId: day.id,
    action: "calendarDay.removed",
    before: { type: day.type, name: day.name },
  });
  return { ok: true };
}

/** New absence type (they all need the admin's approval). */
export async function addAbsenceTypeAction(input: unknown): Promise<CalendarResult> {
  const ctx = await adminCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  const parsed = catalogNameSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const { name } = parsed.data;
  const db = forCompany(ctx.companyId);
  const current = await db.absenceType.findMany({ where: { archivedAt: null } });
  if (current.some((t) => sameName(t.name, name))) return { ok: false, error: "nameTaken" };
  const created = await db.absenceType.create({ data: { companyId: ctx.companyId, name } });
  await audit(db, ctx, {
    entityType: "AbsenceType",
    entityId: created.id,
    action: "absenceType.created",
    after: { name },
  });
  return { ok: true };
}

/** Férias (vacation) is a system type and cannot be removed. */
export async function removeAbsenceTypeAction(input: unknown): Promise<CalendarResult> {
  const ctx = await adminCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const db = forCompany(ctx.companyId);
  const type = await db.absenceType.findFirst({ where: { id: parsed.data.id, archivedAt: null } });
  if (!type) return { ok: false, error: "notFound" };
  if (type.systemKey) return { ok: false, error: "systemType" };
  await db.absenceType.update({ where: { id: type.id }, data: { archivedAt: new Date() } });
  await audit(db, ctx, {
    entityType: "AbsenceType",
    entityId: type.id,
    action: "absenceType.removed",
    before: { name: type.name },
  });
  return { ok: true };
}

export async function addActivityAction(input: unknown): Promise<CalendarResult> {
  const ctx = await adminCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  const parsed = catalogNameSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const { name } = parsed.data;
  const db = forCompany(ctx.companyId);
  const current = await db.internalActivity.findMany({ where: { archivedAt: null } });
  if (current.some((a) => sameName(a.name, name))) return { ok: false, error: "nameTaken" };
  const created = await db.internalActivity.create({ data: { companyId: ctx.companyId, name } });
  await audit(db, ctx, {
    entityType: "InternalActivity",
    entityId: created.id,
    action: "internalActivity.created",
    after: { name },
  });
  return { ok: true };
}

export async function removeActivityAction(input: unknown): Promise<CalendarResult> {
  const ctx = await adminCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const db = forCompany(ctx.companyId);
  const activity = await db.internalActivity.findFirst({
    where: { id: parsed.data.id, archivedAt: null },
  });
  if (!activity) return { ok: false, error: "notFound" };
  await db.internalActivity.update({
    where: { id: activity.id },
    data: { archivedAt: new Date() },
  });
  await audit(db, ctx, {
    entityType: "InternalActivity",
    entityId: activity.id,
    action: "internalActivity.removed",
    before: { name: activity.name },
  });
  return { ok: true };
}
