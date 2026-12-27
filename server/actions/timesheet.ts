"use server";

import * as z from "zod";
import { overtimeTenths, parseHours } from "@/lib/calc";
import { unlockRequestSchema } from "@/lib/schemas/timesheet";
import { addDays, isIsoDate, isoWeek, isoWeekday, mondayOf, type IsoDate } from "@/lib/dates";
import { getActionCtx } from "@/server/auth/session";
import { activeAdmins, hoursApprovers, unlockApprovers } from "@/server/data/approvers";
import { forCompany } from "@/server/data/db";
import { warnByEmail } from "@/server/notifications/email-warning";
import {
  loadLineOptions,
  loadWeek,
  targetKey,
  type GridLine,
  type LineTarget,
  type WeekView,
} from "@/server/data/timesheet";
import { AlreadyDecided } from "@/server/data/already-decided";
import { reopenDays } from "@/server/data/unlock";
import { lockMember } from "@/server/data/vacation-unlock";
import { appToday } from "@/server/today";

// Writing to the weekly grid (Main.dc.html). Each action reads the week again and applies the same
// rules as the screen: only the person themselves, days that accept hours, daily maximum, lines
// from their team. The companyId and memberId always come from the session.

export type CellError = "format" | "step" | "range" | "dayLimit" | "locked" | "generic";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: CellError };

const day = (date: IsoDate) => new Date(`${date}T00:00:00Z`);
const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);
const isoDateSchema = z.string().refine(isIsoDate);
const mondaySchema = isoDateSchema.refine((d) => isoWeekday(d) === 1);

async function memberCtx() {
  const ctx = await getActionCtx();
  return ctx?.kind === "member" ? ctx : null;
}

/**
 * A cell accepts hours on a day that is not blocked and is open (or on a rejected line). Not
 * exported: in a "use server" file, every exported function is an endpoint.
 */
function cellEditable(view: WeekView, line: GridLine, date: IsoDate) {
  const gridDay = view.days.find((d) => d.date === date);
  if (!gridDay) return false;
  // On a blocked day only a cell left with hours can be changed (to set it to 0).
  const tenths = line.cells.find((c) => c.date === date)?.tenths ?? 0;
  if (gridDay.maxTenths === 0 && tenths === 0) return false;
  if (requestedAbsence(line)) return false;
  // Only the open days (not submitted, unlocked or opened by a rejection); the rejected line does
  // not open its days already approved.
  return view.editableDays.includes(date);
}

/** An absence line already requested stays closed until it is decided (or unlocked). */
const requestedAbsence = (line: GridLine) =>
  line.target.kind === "absence" && (line.status === "SUBMITTED" || line.status === "APPROVED");

const saveCellSchema = z.object({
  monday: mondaySchema,
  lineId: z.string().min(1),
  date: isoDateSchema,
  hours: z.string().max(10),
});

/** Saves a cell's hours (autosave). Empty or 0 removes the entry. */
export async function saveCellAction(input: unknown): Promise<Result> {
  const ctx = await memberCtx();
  const parsed = saveCellSchema.safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  const { monday, lineId, date } = parsed.data;
  const hours = parseHours(parsed.data.hours);
  if (!hours.ok) return { ok: false, error: hours.error };

  const db = forCompany(ctx.companyId);
  const view = await loadWeek(db, ctx.memberId, monday);
  const line = view.lines.find((l) => l.id === lineId);
  if (!line || date < monday || date > addDays(monday, 6)) return { ok: false, error: "generic" };
  if (!cellEditable(view, line, date)) return { ok: false, error: "locked" };

  const gridDay = view.days.find((d) => d.date === date)!;
  const others = view.lines
    .filter((l) => l.id !== lineId)
    .reduce((sum, l) => sum + l.cells.find((c) => c.date === date)!.tenths, 0);
  if (others + hours.tenths > gridDay.maxTenths) return { ok: false, error: "dayLimit" };

  // A phase only accepts hours while it is active and the person is in its team; setting to 0 is
  // always possible, to remove hours from a phase closed meanwhile.
  if (line.target.kind === "phase" && hours.tenths > 0) {
    const team = await db.phaseMember.findFirst({
      where: {
        phaseId: line.target.phaseId,
        memberId: ctx.memberId,
        phase: { status: "ACTIVE", project: { status: "ACTIVE" } },
      },
    });
    if (!team) return { ok: false, error: "locked" };
  }

  const where = { lineId, date: day(date) };
  if (line.target.kind === "absence") {
    const existing = await db.absence.findFirst({ where });
    if (hours.tenths === 0) {
      if (existing) await db.absence.delete({ where: { id: existing.id } });
    } else if (existing) {
      await db.absence.update({
        where: { id: existing.id },
        data: { hoursTenths: hours.tenths, status: "DRAFT" },
      });
    } else {
      await db.absence.create({
        data: {
          companyId: ctx.companyId,
          memberId: ctx.memberId,
          absenceTypeId: line.target.absenceTypeId,
          lineId,
          date: day(date),
          hoursTenths: hours.tenths,
        },
      });
    }
  } else {
    const existing = await db.timeEntry.findFirst({ where });
    if (hours.tenths === 0) {
      // A zero draft does not stay: only hours are stored.
      if (existing) await db.timeEntry.delete({ where: { id: existing.id } });
    } else if (existing) {
      await db.timeEntry.update({
        where: { id: existing.id },
        // Correcting a rejected line puts it back in draft.
        data: { hoursTenths: hours.tenths, status: "DRAFT", decisionNote: null },
      });
    } else {
      await db.timeEntry.create({
        data: {
          companyId: ctx.companyId,
          lineId,
          memberId: ctx.memberId,
          phaseId: line.target.kind === "phase" ? line.target.phaseId : null,
          date: day(date),
          hoursTenths: hours.tenths,
        },
      });
    }
  }

  // Overtime: a day's entries above the expected hours are marked.
  const total = others + hours.tenths;
  await db.timeEntry.updateMany({
    where: { memberId: ctx.memberId, date: day(date), line: { weekId: view.weekId! } },
    data: { isOvertime: overtimeTenths(gridDay, total, view.settings) > 0 },
  });
  return { ok: true };
}

const targetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("phase"), phaseId: z.string().min(1) }),
  z.object({ kind: z.literal("internal"), internalActivityId: z.string().min(1) }),
  z.object({ kind: z.literal("absence"), absenceTypeId: z.string().min(1) }),
]);

/** Creates the week (if it does not exist yet) and adds the given available lines. */
async function addLines(
  ctx: NonNullable<Awaited<ReturnType<typeof memberCtx>>>,
  monday: IsoDate,
  wanted: { kind: LineTarget["kind"] }[],
  { inOpenDays = false } = {},
): Promise<Result<{ lines: GridLine[] }>> {
  const db = forCompany(ctx.companyId);
  const view = await loadWeek(db, ctx.memberId, monday);
  // In a submitted week a line is only added on the reopened days (unlock or rejection), and only
  // through Add (decided on 13 Nov 2026); copying the previous week does not.
  if (view.submittedAt && !(inOpenDays && view.editableDays.length > 0)) {
    return { ok: false, error: "locked" };
  }

  const options = await loadLineOptions(
    db,
    ctx.memberId,
    view.lines.map((l) => l.target),
  );
  const available = new Map(
    [...options.phases, ...options.internal, ...options.absences].map((o) => [targetKey(o), o]),
  );
  const targets = wanted
    .map((w) => available.get(targetKey(w as LineTarget)))
    .filter((t): t is LineTarget => Boolean(t));
  if (targets.length === 0) return { ok: true, lines: [] };

  const week =
    view.weekId ??
    (
      await db.timesheetWeek.create({
        data: { companyId: ctx.companyId, memberId: ctx.memberId, weekStart: day(monday) },
      })
    ).id;
  const lastPosition = await db.timesheetLine.aggregate({
    where: { weekId: week },
    _max: { position: true },
  });
  let position = (lastPosition._max.position ?? -1) + 1;
  const lines: GridLine[] = [];
  for (const target of targets) {
    const created = await db.timesheetLine.create({
      data: {
        companyId: ctx.companyId,
        weekId: week,
        position: position++,
        phaseId: target.kind === "phase" ? target.phaseId : null,
        internalActivityId: target.kind === "internal" ? target.internalActivityId : null,
        absenceTypeId: target.kind === "absence" ? target.absenceTypeId : null,
      },
    });
    lines.push({
      id: created.id,
      target,
      cells: view.days.map((d) => ({ date: d.date, tenths: 0, status: null })),
      totalTenths: 0,
      status: "DRAFT",
      rejectionNotes: [],
    });
  }
  return { ok: true, lines };
}

/** Add project: a phase from the team, an internal activity or an absence. */
export async function addLineAction(input: unknown): Promise<Result<{ lines: GridLine[] }>> {
  const ctx = await memberCtx();
  const parsed = z.object({ monday: mondaySchema, target: targetSchema }).safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  return addLines(ctx, parsed.data.monday, [parsed.data.target], { inOpenDays: true });
}

/**
 * Copy previous week: the project and internal activity lines still available, without hours.
 * Absences are not copied.
 */
export async function copyPreviousWeekAction(
  input: unknown,
): Promise<Result<{ lines: GridLine[] }>> {
  const ctx = await memberCtx();
  const parsed = z.object({ monday: mondaySchema }).safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  const db = forCompany(ctx.companyId);
  const previous = await loadWeek(db, ctx.memberId, addDays(parsed.data.monday, -7));
  const wanted = previous.lines.map((l) => l.target).filter((t) => t.kind !== "absence");
  return addLines(ctx, parsed.data.monday, wanted);
}

/** Removes a line without hours, in a week not submitted or with reopened days. */
export async function removeLineAction(input: unknown): Promise<Result> {
  const ctx = await memberCtx();
  const parsed = z.object({ monday: mondaySchema, lineId: z.string().min(1) }).safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  const db = forCompany(ctx.companyId);
  const view = await loadWeek(db, ctx.memberId, parsed.data.monday);
  const line = view.lines.find((l) => l.id === parsed.data.lineId);
  if (!line) return { ok: false, error: "generic" };
  const open = !view.submittedAt || view.editableDays.length > 0;
  if (!open || line.totalTenths > 0) return { ok: false, error: "locked" };
  await db.timeEntry.deleteMany({ where: { lineId: line.id } });
  await db.absence.deleteMany({ where: { lineId: line.id } });
  await db.timesheetLine.delete({ where: { id: line.id } });
  return { ok: true };
}

export type SubmitResult =
  | { ok: true; autoApproved: boolean }
  | { ok: false; error: "incomplete"; missingTenths: number; expectedTenths: number }
  | { ok: false; error: "phaseClosed"; phase: string }
  | { ok: false; error: "overLimit" | "locked" | "generic" };

/**
 * Submit the week: only with the person's total and no day above the maximum. The hours are locked
 * and go to whoever approves; the admin's are approved at once, with the hourly cost stored and a
 * record in the audit log. Absence lines become absence requests.
 */
export async function submitWeekAction(input: unknown): Promise<SubmitResult> {
  const ctx = await memberCtx();
  const parsed = z.object({ monday: mondaySchema }).safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  const { monday } = parsed.data;
  const db = forCompany(ctx.companyId);
  const view = await loadWeek(db, ctx.memberId, monday);

  // First submission, or after correcting rejected lines or unlocked days. A line without hours has
  // nothing to submit.
  const pendingLines = view.lines.filter(
    (l) => (l.status === "DRAFT" || l.status === "REJECTED") && l.totalTenths > 0,
  );
  if (view.submittedAt && pendingLines.length === 0) return { ok: false, error: "locked" };
  // Hours in a closed phase (or one whose team the person has left) do not go for approval.
  const phaseLines = pendingLines.filter((l) => l.target.kind === "phase" && l.totalTenths > 0);
  if (phaseLines.length > 0) {
    const open = await db.phaseMember.findMany({
      where: { memberId: ctx.memberId, phase: { status: "ACTIVE", project: { status: "ACTIVE" } } },
      select: { phaseId: true },
    });
    const active = new Set(open.map((m) => m.phaseId));
    const closed = phaseLines.find(
      (l) => l.target.kind === "phase" && !active.has(l.target.phaseId),
    );
    if (closed && closed.target.kind === "phase") {
      const { projectCode, phaseName } = closed.target;
      return { ok: false, error: "phaseClosed", phase: `${projectCode} · ${phaseName}` };
    }
  }
  if (view.check.overLimitDays.length > 0) return { ok: false, error: "overLimit" };
  if (view.check.missingTenths > 0) {
    return {
      ok: false,
      error: "incomplete",
      missingTenths: view.check.missingTenths,
      expectedTenths: view.check.expectedTenths,
    };
  }

  const now = new Date();
  const auto = ctx.role === "ADMIN";
  const weekId =
    view.weekId ??
    (
      await db.timesheetWeek.create({
        data: { companyId: ctx.companyId, memberId: ctx.memberId, weekStart: day(monday) },
      })
    ).id;
  const decided = auto ? { decidedById: ctx.memberId, decidedAt: now } : {};
  const absenceLines = pendingLines.filter((l) => l.target.kind === "absence" && l.totalTenths > 0);

  const requests = await db
    .$transaction(async (tx) => {
      // Two tabs, the network repeating the request, or the absence's "Pedir" in another tab: lock
      // on the person (the same as "Pedir"), and the week is only saved if nobody submitted it
      // since it was read.
      await lockMember(tx, ctx.memberId);
      const { count: unchanged } = await tx.timesheetWeek.updateMany({
        where: { id: weekId, submittedAt: view.submittedAt },
        data: { submittedAt: now, reopenedDates: [] },
      });
      if (unchanged !== 1) throw new AlreadyDecided();
      // This week's unlocked days close again.
      await tx.unlockRequest.updateMany({
        where: {
          memberId: ctx.memberId,
          status: "APPROVED",
          closedAt: null,
          startDate: { lte: day(addDays(monday, 6)) },
          endDate: { gte: day(monday) },
        },
        data: { closedAt: now },
      });

      const open = { line: { weekId } };
      if (!auto) {
        await tx.timeEntry.updateMany({
          where: { ...open, status: { in: ["DRAFT", "REJECTED"] } },
          data: { status: "SUBMITTED", submittedAt: now },
        });
      } else {
        // The hourly cost is stored in the entry at the moment of approval.
        const [member, rates, entries] = await Promise.all([
          tx.member.findUniqueOrThrow({ where: { id: ctx.memberId } }),
          tx.phaseMember.findMany({ where: { memberId: ctx.memberId } }),
          tx.timeEntry.findMany({ where: { ...open, status: { in: ["DRAFT", "REJECTED"] } } }),
        ]);
        const rate = new Map(rates.map((r) => [r.phaseId, r.rateCents]));
        for (const entry of entries) {
          await tx.timeEntry.update({
            where: { id: entry.id },
            data: {
              status: "APPROVED",
              submittedAt: now,
              ...decided,
              decisionNote: null,
              approvedRateCents:
                (entry.phaseId ? rate.get(entry.phaseId) : undefined) ?? member.baseRateCents,
            },
          });
        }
      }

      // Each absence line with hours becomes an absence request (the admin approves).
      const created: { id: string; from: IsoDate; to: IsoDate }[] = [];
      for (const line of absenceLines) {
        if (line.target.kind !== "absence") continue;
        // The line's days not requested yet are read after the lock: if they were already requested
        // in another tab, this line creates no request (empty).
        const open = await tx.absence.findMany({
          where: { lineId: line.id, status: { in: ["DRAFT", "REJECTED"] } },
          select: { id: true, date: true, hoursTenths: true },
          orderBy: { date: "asc" },
        });
        const dates = open.filter((a) => a.hoursTenths > 0).map((a) => toIso(a.date));
        if (dates.length === 0) continue;
        const fields = {
          startDate: day(dates[0]),
          endDate: day(dates.at(-1)!),
          status: auto ? ("APPROVED" as const) : ("SUBMITTED" as const),
          submittedAt: now,
          ...decided,
        };
        // After an unlock, this line's request went back to draft: the same one goes on.
        const reopened = await tx.absenceRequest.findFirst({
          where: { lineId: line.id, status: "DRAFT" },
        });
        const request = reopened
          ? await tx.absenceRequest.update({ where: { id: reopened.id }, data: fields })
          : await tx.absenceRequest.create({
              data: {
                companyId: ctx.companyId,
                memberId: ctx.memberId,
                absenceTypeId: line.target.absenceTypeId,
                lineId: line.id,
                ...fields,
              },
            });
        const { count } = await tx.absence.updateMany({
          where: { id: { in: open.map((a) => a.id) }, status: { in: ["DRAFT", "REJECTED"] } },
          data: { status: auto ? "APPROVED" : "SUBMITTED", requestId: request.id },
        });
        if (count !== open.length) throw new AlreadyDecided();
        created.push({ id: request.id, from: dates[0], to: dates.at(-1)! });
      }

      await tx.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          entityType: "TimesheetWeek",
          entityId: weekId,
          action: auto ? "timesheet.submittedAndApproved" : "timesheet.submitted",
          after: { monday, totalTenths: view.check.totalTenths },
        },
      });
      return created;
    })
    .catch((error: unknown) => {
      if (error instanceof AlreadyDecided) return error;
      throw error;
    });
  if (requests instanceof AlreadyDecided) return { ok: false, error: "locked" };

  if (!auto) {
    const withHours = pendingLines.filter((l) => l.totalTenths > 0);
    const recipients = await hoursApprovers(db, ctx.memberId, {
      phaseIds: withHours.flatMap((l) => (l.target.kind === "phase" ? [l.target.phaseId] : [])),
      otherLines: withHours.some((l) => l.target.kind === "internal"),
    });
    const week = isoWeek(monday).week;
    // A new submission replaces the previous request for the same week, but only for those being
    // notified again: another PM with lines still pending keeps theirs.
    await db.notification.updateMany({
      where: {
        entityId: weekId,
        type: "HOURS_SUBMITTED",
        resolvedAt: null,
        recipientId: { in: recipients },
      },
      data: { resolvedAt: now },
    });
    const admins = requests.length > 0 ? await activeAdmins(db, ctx.memberId) : [];
    const notifications = [
      ...recipients.map((recipientId) => ({
        companyId: ctx.companyId,
        recipientId,
        type: "HOURS_SUBMITTED" as const,
        entityType: "TimesheetWeek",
        entityId: weekId,
        data: { by: ctx.memberId, week },
      })),
      ...requests.flatMap((request) =>
        admins.map((recipientId) => ({
          companyId: ctx.companyId,
          recipientId,
          type: "ABSENCE_REQUESTED" as const,
          entityType: "AbsenceRequest",
          entityId: request.id,
          data: { by: ctx.memberId, from: request.from, to: request.to },
        })),
      ),
    ];
    await db.notification.createMany({ data: notifications });
    warnByEmail(notifications.map((n) => n.recipientId));
  }
  return { ok: true, autoApproved: auto };
}

export type UnlockResult =
  | { ok: true; approved: boolean; from: IsoDate; to: IsoDate }
  | {
      ok: false;
      error: "notContiguous" | "alreadyRequested" | "reasonRequired" | "locked" | "generic";
    };

const unlockSchema = unlockRequestSchema.extend({ monday: mondaySchema });

/**
 * Request an unlock of days in a submitted week, with the phase involved and the reason. The PM of
 * the phase's project decides (or the admins, if the requester is that PM); the admin's request is
 * approved at once and the days open.
 */
export async function requestUnlockAction(input: unknown): Promise<UnlockResult> {
  const ctx = await memberCtx();
  if (!ctx) return { ok: false, error: "generic" };
  const parsed = unlockSchema.safeParse(input);
  if (!parsed.success) {
    const reasonIssue = parsed.error.issues.some((i) => i.path[0] === "reason");
    return { ok: false, error: reasonIssue ? "reasonRequired" : "generic" };
  }
  const { monday, phaseId, reason } = parsed.data;

  const db = forCompany(ctx.companyId);
  const view = await loadWeek(db, ctx.memberId, monday);
  if (!view.submittedAt || !view.weekId) return { ok: false, error: "locked" };
  if (!view.lines.some((l) => l.target.kind === "phase" && l.target.phaseId === phaseId)) {
    return { ok: false, error: "generic" };
  }

  // Days that can be requested: working and closed. They must be consecutive (blocked ones do not
  // count).
  const candidates = view.days
    .filter((d) => d.block === null && !view.editableDays.includes(d.date))
    .map((d) => d.date);
  const wanted = new Set(parsed.data.dates);
  const indexes = candidates.flatMap((date, i) => (wanted.has(date) ? [i] : []));
  if (indexes.length !== wanted.size) return { ok: false, error: "generic" };
  if (indexes.at(-1)! - indexes[0] !== indexes.length - 1) {
    return { ok: false, error: "notContiguous" };
  }
  const from = candidates[indexes[0]];
  const to = candidates[indexes.at(-1)!];
  if (view.pendingUnlocks.some((u) => u.from <= to && u.to >= from)) {
    return { ok: false, error: "alreadyRequested" };
  }

  const now = new Date();
  const approved = ctx.role === "ADMIN";
  const request = await db
    .$transaction(async (tx) => {
      // Two tabs, or the network repeating the request: after the lock, checks again whether there
      // is a pending unlock on those days (like the check above), or an approved and still open one
      // (as in loadWeek) on one of the chosen days. Only on the chosen ones: a day already open may
      // be in the middle of the range.
      await lockMember(tx, ctx.memberId);
      const overlapping = await tx.unlockRequest.findMany({
        where: {
          memberId: ctx.memberId,
          startDate: { lte: day(to) },
          endDate: { gte: day(from) },
          OR: [{ status: "SUBMITTED" }, { status: "APPROVED", closedAt: null }],
        },
        select: { status: true, startDate: true, endDate: true },
      });
      const taken = overlapping.some(
        (u) =>
          u.status === "SUBMITTED" ||
          [...wanted].some((d) => d >= toIso(u.startDate) && d <= toIso(u.endDate)),
      );
      if (taken) throw new AlreadyDecided("alreadyRequested");
      const created = await tx.unlockRequest.create({
        data: {
          companyId: ctx.companyId,
          memberId: ctx.memberId,
          phaseId,
          startDate: day(from),
          endDate: day(to),
          reason,
          status: approved ? "APPROVED" : "SUBMITTED",
          submittedAt: now,
          ...(approved && { decidedById: ctx.memberId, decidedAt: now }),
        },
      });
      if (approved) await reopenDays(tx, ctx.memberId, from, to);
      await tx.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          entityType: "UnlockRequest",
          entityId: created.id,
          action: approved ? "unlock.requestedAndApproved" : "unlock.requested",
          after: { from, to, phaseId, reason },
        },
      });
      return created;
    })
    .catch((error: unknown) => {
      if (error instanceof AlreadyDecided) return error;
      throw error;
    });
  if (request instanceof AlreadyDecided) return { ok: false, error: "alreadyRequested" };

  if (!approved) {
    const recipients = await unlockApprovers(db, ctx.memberId, phaseId);
    const notifications = recipients.map((recipientId) => ({
      companyId: ctx.companyId,
      recipientId,
      type: "UNLOCK_REQUESTED" as const,
      entityType: "UnlockRequest",
      entityId: request.id,
      data: { by: ctx.memberId, from, to },
    }));
    await db.notification.createMany({ data: notifications });
    warnByEmail(notifications.map((n) => n.recipientId));
  }
  return { ok: true, approved, from, to };
}

export type AbsenceRequestResult =
  | { ok: true; approved: boolean; from: IsoDate; to: IsoDate }
  | { ok: false; error: "notFuture" | "locked" | "generic" };

/**
 * "Pedir" on an absence line in a future week: the request goes to the admin right away, without
 * waiting for the week to be submitted. The admin's own is approved at once.
 */
export async function requestAbsenceAction(input: unknown): Promise<AbsenceRequestResult> {
  const ctx = await memberCtx();
  const parsed = z.object({ monday: mondaySchema, lineId: z.string().min(1) }).safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  const { monday, lineId } = parsed.data;
  if (monday <= mondayOf(appToday())) return { ok: false, error: "notFuture" };

  const db = forCompany(ctx.companyId);
  const view = await loadWeek(db, ctx.memberId, monday);
  const line = view.lines.find((l) => l.id === lineId);
  if (!line || line.target.kind !== "absence") return { ok: false, error: "generic" };
  // In draft, or refused and corrected (it is requested again).
  const requestable = line.status === "DRAFT" || line.status === "REJECTED";
  if (view.submittedAt || !requestable || line.totalTenths === 0) {
    return { ok: false, error: "locked" };
  }

  const now = new Date();
  const approved = ctx.role === "ADMIN";
  const absenceTypeId = line.target.absenceTypeId;
  const done = await db
    .$transaction(async (tx) => {
      // Two tabs, the network repeating the request, or the week submitted in another tab: after
      // the lock, the line's days not requested yet are read again, and the request only stays if
      // the save changes all of them.
      await lockMember(tx, ctx.memberId);
      const open = await tx.absence.findMany({
        where: { lineId, status: { in: ["DRAFT", "REJECTED"] } },
        select: { id: true, date: true, hoursTenths: true },
        orderBy: { date: "asc" },
      });
      const dates = open.filter((a) => a.hoursTenths > 0).map((a) => toIso(a.date));
      if (dates.length === 0) throw new AlreadyDecided();
      const [from, to] = [dates[0], dates.at(-1)!];
      const created = await tx.absenceRequest.create({
        data: {
          companyId: ctx.companyId,
          memberId: ctx.memberId,
          absenceTypeId,
          lineId,
          startDate: day(from),
          endDate: day(to),
          status: approved ? "APPROVED" : "SUBMITTED",
          submittedAt: now,
          ...(approved && { decidedById: ctx.memberId, decidedAt: now }),
        },
      });
      const { count } = await tx.absence.updateMany({
        where: { id: { in: open.map((a) => a.id) }, status: { in: ["DRAFT", "REJECTED"] } },
        data: { status: approved ? "APPROVED" : "SUBMITTED", requestId: created.id },
      });
      if (count !== open.length) throw new AlreadyDecided();
      await tx.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          entityType: "AbsenceRequest",
          entityId: created.id,
          action: approved ? "absence.requestedAndApproved" : "absence.requested",
          after: { from, to, absenceTypeId },
        },
      });
      return { request: created, from, to };
    })
    .catch((error: unknown) => {
      if (error instanceof AlreadyDecided) return error;
      throw error;
    });
  if (done instanceof AlreadyDecided) return { ok: false, error: "locked" };
  const { request, from, to } = done;

  if (!approved) {
    const admins = await activeAdmins(db, ctx.memberId);
    const notifications = admins.map((recipientId) => ({
      companyId: ctx.companyId,
      recipientId,
      type: "ABSENCE_REQUESTED" as const,
      entityType: "AbsenceRequest",
      entityId: request.id,
      data: { by: ctx.memberId, from, to },
    }));
    await db.notification.createMany({ data: notifications });
    warnByEmail(notifications.map((n) => n.recipientId));
  }
  return { ok: true, approved, from, to };
}
