"use server";

import * as z from "zod";
import { checkVacationRequest, dailyHoursTenths } from "@/lib/calc";
import { isIsoDate, isWorkday, addDays, yearOf, type IsoDate } from "@/lib/dates";
import { ctxCan } from "@/server/auth/context";
import { getActionCtx } from "@/server/auth/session";
import { AlreadyDecided } from "@/server/data/already-decided";
import { activeAdmins } from "@/server/data/approvers";
import { forCompany } from "@/server/data/db";
import { warnByEmail } from "@/server/notifications/email-warning";
import { loadSchedules } from "@/server/data/timesheet";
import { loadVacationYear } from "@/server/data/vacation";
import {
  countApprovedVacation,
  lockMember,
  pendingUnlockDays,
  releaseVacationDays,
  reopenIfSubmitted,
} from "@/server/data/vacation-unlock";
import { appToday } from "@/server/today";

// Submit vacation in the calendar (Main.dc.html): working days from today on, free, within the
// balance. The admin approves; the admin's own is approved at once (with an audit log record).

export type VacationResult =
  | { ok: true; approved: boolean; days: number }
  | {
      ok: false;
      error: "empty" | "past" | "taken" | "exceedsBalance" | "hasHours" | "generic";
    };

const day = (date: IsoDate) => new Date(`${date}T00:00:00Z`);

/**
 * Periods of consecutive working days (weekends and public holidays in between do not break them).
 */
function runs(days: IsoDate[], blocked: ReadonlySet<IsoDate>): IsoDate[][] {
  const result: IsoDate[][] = [];
  for (const date of days) {
    const last = result.at(-1);
    let next = last ? addDays(last.at(-1)!, 1) : null;
    while (next && next < date && !isWorkday(next, blocked)) next = addDays(next, 1);
    if (last && next === date) last.push(date);
    else result.push([date]);
  }
  return result;
}

export async function requestVacationAction(input: unknown): Promise<VacationResult> {
  const ctx = await getActionCtx();
  const parsed = z
    .object({ dates: z.array(z.string().refine(isIsoDate)).min(1).max(60) })
    .safeParse(input);
  if (!ctx || ctx.kind !== "member" || !parsed.success) return { ok: false, error: "generic" };
  const year = yearOf(parsed.data.dates[0]);
  if (parsed.data.dates.some((d) => yearOf(d) !== year)) return { ok: false, error: "generic" };

  const db = forCompany(ctx.companyId);
  const vacation = await loadVacationYear(db, ctx.memberId, year);
  const blocked = new Set(vacation.holidays.map((h) => h.date));
  const check = checkVacationRequest({
    dates: parsed.data.dates,
    today: appToday(),
    blocked,
    taken: new Set([...vacation.approved, ...vacation.pending]),
    availableDays: vacation.balance.availableDays,
  });
  if (!check.ok) return { ok: false, error: check.error };

  // Days with hours already recorded (project, activity or grid absence) cannot become vacation.
  const onDays = {
    memberId: ctx.memberId,
    hoursTenths: { gt: 0 },
    date: { in: check.days.map(day) },
  };
  const [withHours, withAbsences] = await Promise.all([
    db.timeEntry.count({ where: onDays }),
    db.absence.count({ where: { ...onDays, lineId: { not: null } } }),
  ]);
  if (withHours + withAbsences > 0) return { ok: false, error: "hasHours" };

  const [vacationType, weeklyOn] = await Promise.all([
    db.absenceType.findFirstOrThrow({ where: { systemKey: "VACATION" } }),
    loadSchedules(db, ctx.memberId),
  ]);
  const now = new Date();
  const approved = ctx.role === "ADMIN";
  const status = approved ? "APPROVED" : "SUBMITTED";
  const decided = approved ? { decidedById: ctx.memberId, decidedAt: now } : {};

  const requests = await db
    .$transaction(async (tx) => {
      // Lock on the person: two vacation requests of theirs (double click, another tab) go one at a
      // time, and the second checks again with what the first one saved: it refuses a day that was
      // booked meanwhile, or the balance if their days increased.
      await tx.member.update({ where: { id: ctx.memberId }, data: { updatedAt: now } });
      const own = await tx.absence.findMany({
        where: {
          memberId: ctx.memberId,
          absenceTypeId: vacationType.id,
          status: { in: ["APPROVED", "SUBMITTED"] },
          date: { gte: day(`${year}-01-01`), lte: day(`${year}-12-31`) },
        },
        select: { date: true },
      });
      // The days already booked are always checked (the days themselves, not just how many); the
      // balance only drops if their days increased meanwhile.
      const before = vacation.approved.length + vacation.pending.length;
      const again = checkVacationRequest({
        dates: parsed.data.dates,
        today: appToday(),
        blocked,
        taken: new Set(own.map((a) => a.date.toISOString().slice(0, 10))),
        availableDays: vacation.balance.availableDays - Math.max(0, own.length - before),
      });
      if (!again.ok) {
        throw new AlreadyDecided(again.error === "exceedsBalance" ? "exceedsBalance" : "taken");
      }
      const created: { id: string; from: IsoDate; to: IsoDate }[] = [];
      for (const period of runs(check.days, blocked)) {
        const [from, to] = [period[0], period.at(-1)!];
        const request = await tx.absenceRequest.create({
          data: {
            companyId: ctx.companyId,
            memberId: ctx.memberId,
            absenceTypeId: vacationType.id,
            startDate: day(from),
            endDate: day(to),
            status,
            submittedAt: now,
            ...decided,
          },
        });
        await tx.absence.createMany({
          data: period.map((date) => ({
            companyId: ctx.companyId,
            memberId: ctx.memberId,
            absenceTypeId: vacationType.id,
            requestId: request.id,
            date: day(date),
            // Vacation fills in the person's hours for the day (weekly hours ÷ 5).
            hoursTenths: dailyHoursTenths(weeklyOn(date)),
            status,
          })),
        });
        await tx.auditLog.create({
          data: {
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            entityType: "AbsenceRequest",
            entityId: request.id,
            action: approved ? "vacation.requestedAndApproved" : "vacation.requested",
            after: { from, to, days: period.length },
          },
        });
        created.push({ id: request.id, from, to });
      }
      return created;
    })
    .catch((error: unknown) => {
      if (error instanceof AlreadyDecided) return error;
      throw error;
    });
  if (requests instanceof AlreadyDecided) {
    return { ok: false, error: requests.code === "exceedsBalance" ? "exceedsBalance" : "taken" };
  }

  if (!approved) {
    const admins = await activeAdmins(db, ctx.memberId);
    const notifications = requests.flatMap((request) =>
      admins.map((recipientId) => ({
        companyId: ctx.companyId,
        recipientId,
        type: "ABSENCE_REQUESTED" as const,
        entityType: "AbsenceRequest",
        entityId: request.id,
        data: { by: ctx.memberId, from: request.from, to: request.to },
      })),
    );
    await db.notification.createMany({ data: notifications });
    warnByEmail(notifications.map((n) => n.recipientId));
  }
  return { ok: true, approved, days: check.days.length };
}

const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);
const reasonSchema = z.string().trim().min(1).max(500);
const reasonMissing = (error: z.ZodError) => error.issues.some((i) => i.path[0] === "reason");
const sortedUnique = (dates: IsoDate[]) => [...new Set(dates)].sort();

export type WithdrawVacationResult =
  { ok: true; days: number } | { ok: false; error: "notFound" | "generic" };

/**
 * Withdraw a vacation request still pending: the whole request and its days become CANCELLED and
 * return to the balance, without approval. If the admin decided it meanwhile, nothing changes.
 */
export async function withdrawVacationAction(input: unknown): Promise<WithdrawVacationResult> {
  const ctx = await getActionCtx();
  const parsed = z.object({ requestId: z.string().min(1) }).safeParse(input);
  if (!ctx || ctx.kind !== "member" || !parsed.success) return { ok: false, error: "generic" };
  const { requestId } = parsed.data;

  const db = forCompany(ctx.companyId);
  const now = new Date();
  const days = await db
    .$transaction(async (tx) => {
      // Only the person's own vacation request and only if still pending.
      const { count } = await tx.absenceRequest.updateMany({
        where: {
          id: requestId,
          memberId: ctx.memberId,
          status: "SUBMITTED",
          absenceType: { systemKey: "VACATION" },
        },
        data: { status: "CANCELLED" },
      });
      if (count === 0) throw new AlreadyDecided();
      const own = await tx.absence.findMany({
        where: { requestId, status: "SUBMITTED" },
        select: { date: true },
        orderBy: { date: "asc" },
      });
      await tx.absence.updateMany({
        where: { requestId, status: "SUBMITTED" },
        data: { status: "CANCELLED" },
      });
      const dates = own.map((a) => toIso(a.date));
      await reopenIfSubmitted(tx, ctx.memberId, dates);
      await tx.notification.updateMany({
        where: { entityId: requestId, type: "ABSENCE_REQUESTED", resolvedAt: null },
        data: { resolvedAt: now },
      });
      await tx.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          entityType: "AbsenceRequest",
          entityId: requestId,
          action: "vacation.withdrawn",
          before: { status: "SUBMITTED" },
          after: { status: "CANCELLED", dates },
        },
      });
      return dates.length;
    })
    .catch((error: unknown) => {
      if (error instanceof AlreadyDecided) return error;
      throw error;
    });
  if (days instanceof AlreadyDecided) return { ok: false, error: "notFound" };
  return { ok: true, days };
}

export type VacationUnlockResult =
  | { ok: true; approved: boolean; days: number }
  | {
      ok: false;
      error:
        | "reasonRequired"
        | "notApproved"
        | "notContiguous"
        | "closedYear"
        | "alreadyRequested"
        | "generic";
    };

/**
 * Request the unlock of approved, consecutive vacation days, with a reason. The admin decides; the
 * admin's request is approved at once and the days leave the vacation. Only from the current year
 * on (decided on 14 Nov 2026).
 */
export async function requestVacationUnlockAction(input: unknown): Promise<VacationUnlockResult> {
  const ctx = await getActionCtx();
  if (!ctx || ctx.kind !== "member") return { ok: false, error: "generic" };
  const parsed = z
    .object({ dates: z.array(z.string().refine(isIsoDate)).min(1).max(60), reason: reasonSchema })
    .safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: reasonMissing(parsed.error) ? "reasonRequired" : "generic" };
  }
  const dates = sortedUnique(parsed.data.dates as IsoDate[]);
  const { reason } = parsed.data;
  const year = yearOf(dates[0]);
  if (dates.some((d) => yearOf(d) !== year)) return { ok: false, error: "generic" };
  if (year < yearOf(appToday())) return { ok: false, error: "closedYear" };

  const db = forCompany(ctx.companyId);
  const vacation = await loadVacationYear(db, ctx.memberId, year);
  const approvedDays = new Set(vacation.approved);
  if (dates.some((d) => !approvedDays.has(d))) return { ok: false, error: "notApproved" };
  const blocked = new Set(vacation.holidays.map((h) => h.date));
  if (runs(dates, blocked).length !== 1) return { ok: false, error: "notContiguous" };

  const now = new Date();
  const approved = ctx.role === "ADMIN";
  const request = await db
    .$transaction(async (tx) => {
      // Two clicks, or a direct unlock by the admin at the same time: after the lock, checks again
      // whether the days are still approved vacation and do not have a request already.
      await lockMember(tx, ctx.memberId);
      if ((await countApprovedVacation(tx, ctx.memberId, dates)) !== dates.length) {
        throw new AlreadyDecided("notApproved");
      }
      if ((await pendingUnlockDays(tx, ctx.memberId, dates)).length > 0) {
        throw new AlreadyDecided("alreadyRequested");
      }
      const created = await tx.vacationUnlockRequest.create({
        data: {
          companyId: ctx.companyId,
          memberId: ctx.memberId,
          dates: dates.map(day),
          reason,
          status: approved ? "APPROVED" : "SUBMITTED",
          submittedAt: now,
          ...(approved && { decidedById: ctx.memberId, decidedAt: now }),
        },
      });
      if (approved) await releaseVacationDays(tx, ctx.memberId, dates);
      await tx.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          entityType: "VacationUnlockRequest",
          entityId: created.id,
          action: approved ? "vacationUnlock.requestedAndApproved" : "vacationUnlock.requested",
          after: { dates, reason },
        },
      });
      return created;
    })
    .catch((error: unknown) => {
      if (error instanceof AlreadyDecided) return error;
      throw error;
    });
  if (request instanceof AlreadyDecided) {
    return {
      ok: false,
      error: request.code === "alreadyRequested" ? "alreadyRequested" : "notApproved",
    };
  }

  if (!approved) {
    const admins = await activeAdmins(db, ctx.memberId);
    const notifications = admins.map((recipientId) => ({
      companyId: ctx.companyId,
      recipientId,
      type: "VACATION_UNLOCK_REQUESTED" as const,
      entityType: "VacationUnlockRequest",
      entityId: request.id,
      data: { by: ctx.memberId, from: dates[0], to: dates.at(-1)! },
    }));
    await db.notification.createMany({ data: notifications });
    warnByEmail(notifications.map((n) => n.recipientId));
  }
  return { ok: true, approved, days: dates.length };
}

export type DirectUnlockResult =
  | { ok: true; people: number }
  | {
      ok: false;
      error:
        | "forbidden"
        | "reasonRequired"
        | "closedYear"
        | "notApproved"
        | "alreadyRequested"
        | "generic";
    };

/**
 * The admin directly unlocks, with a reason, several people's approved vacation on one day
 * (Management › Calendar, to set a company day; decided on 14 Nov 2026). All or nothing; each
 * person is told, with the reason.
 */
export async function unlockVacationAction(input: unknown): Promise<DirectUnlockResult> {
  const ctx = await getActionCtx();
  if (!ctx || ctx.kind !== "member" || !ctxCan(ctx, "absence.decide")) {
    return { ok: false, error: "forbidden" };
  }
  const parsed = z
    .object({
      date: z.string().refine(isIsoDate),
      memberIds: z.array(z.string().min(1)).min(1).max(500),
      reason: reasonSchema,
    })
    .safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: reasonMissing(parsed.error) ? "reasonRequired" : "generic" };
  }
  const date = parsed.data.date as IsoDate;
  const { reason } = parsed.data;
  // In order, so that two admins at the same time lock the people in the same order.
  const memberIds = [...new Set(parsed.data.memberIds)].sort();
  if (yearOf(date) < yearOf(appToday())) return { ok: false, error: "closedYear" };

  const db = forCompany(ctx.companyId);
  // People in this company, active or not (the day is also blocked by inactive ones).
  if ((await db.member.count({ where: { id: { in: memberIds } } })) !== memberIds.length) {
    return { ok: false, error: "generic" };
  }

  const now = new Date();
  const done = await db
    .$transaction(async (tx) => {
      const created: { id: string; memberId: string }[] = [];
      for (const memberId of memberIds) {
        await lockMember(tx, memberId);
        if ((await countApprovedVacation(tx, memberId, [date])) !== 1) {
          throw new AlreadyDecided("notApproved");
        }
        if ((await pendingUnlockDays(tx, memberId, [date])).length > 0) {
          throw new AlreadyDecided("alreadyRequested");
        }
        const request = await tx.vacationUnlockRequest.create({
          data: {
            companyId: ctx.companyId,
            memberId,
            dates: [day(date)],
            reason,
            status: "APPROVED",
            submittedAt: now,
            decidedById: ctx.memberId,
            decidedAt: now,
          },
        });
        await releaseVacationDays(tx, memberId, [date]);
        await tx.auditLog.create({
          data: {
            companyId: ctx.companyId,
            actorUserId: ctx.userId,
            entityType: "VacationUnlockRequest",
            entityId: request.id,
            action: "vacation.unlocked",
            after: { memberId, dates: [date], reason },
          },
        });
        created.push({ id: request.id, memberId });
      }
      const notifications = created
        .filter((c) => c.memberId !== ctx.memberId)
        .map((c) => ({
          companyId: ctx.companyId,
          recipientId: c.memberId,
          type: "VACATION_UNLOCKED" as const,
          entityType: "VacationUnlockRequest",
          entityId: c.id,
          data: { by: ctx.memberId, from: date, to: date, note: reason },
        }));
      await tx.notification.createMany({ data: notifications });
      return notifications.map((n) => n.recipientId);
    })
    .catch((error: unknown) => {
      if (error instanceof AlreadyDecided) return error;
      throw error;
    });
  if (done instanceof AlreadyDecided) {
    return {
      ok: false,
      error: done.code === "alreadyRequested" ? "alreadyRequested" : "notApproved",
    };
  }
  warnByEmail(done);
  return { ok: true, people: memberIds.length };
}
