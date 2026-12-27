"use server";

import * as z from "zod";
import { isoWeek, mondayOf, type IsoDate } from "@/lib/dates";
import { getActionCtx } from "@/server/auth/session";
import { ctxCan } from "@/server/auth/context";
import {
  loadAbsenceApprovals,
  loadHourApprovals,
  loadUnlockApprovals,
  loadVacationUnlockApprovals,
  type Approver,
} from "@/server/data/approvals";
import { AlreadyDecided } from "@/server/data/already-decided";
import { forCompany } from "@/server/data/db";
import { warnByEmail } from "@/server/notifications/email-warning";
import type { ScopedDb } from "@/server/data/scoped";
import { reopenDays } from "@/server/data/unlock";
import { lockMember, releaseVacationDays, reopenIfSubmitted } from "@/server/data/vacation-unlock";

// Deciding hours in Approvals (Aprovacoes.dc.html). Each action reads again what this person can
// decide: only their lines, never their own work. Rejecting requires a note.

export type DecisionResult =
  | { ok: true; weekApproved?: boolean }
  | { ok: false; error: "noteRequired" | "notFound" | "generic" };

const noteSchema = z
  .string()
  .trim()
  .min(1, { error: "noteRequired" })
  .max(500, { error: "noteRequired" });

async function approverCtx() {
  const ctx = await getActionCtx();
  if (!ctx || ctx.kind !== "member" || !ctxCan(ctx, "approvals.access")) return null;
  return ctx;
}

/**
 * Deciding something another person may be deciding at the same time: if, after the lock, it was
 * already decided, nothing is saved and the action returns "notFound" ("Este pedido já foi
 * tratado.").
 */
async function decideOnce<T>(work: () => Promise<T>): Promise<T | "alreadyDecided"> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AlreadyDecided) return "alreadyDecided";
    throw error;
  }
}

/**
 * Lock on the week: decisions on the same week go one at a time, and the next one reads what the
 * previous one saved. Writes the Monday over itself (it never changes).
 */
function lockWeek(
  tx: Parameters<Parameters<ScopedDb["$transaction"]>[0]>[0],
  weekId: string,
  monday: string,
) {
  return tx.timesheetWeek.update({
    where: { id: weekId },
    data: { weekStart: new Date(`${monday}T00:00:00Z`) },
  });
}

/** The week as this person sees it (only the lines they decide), or null. */
async function visibleWeek(db: ScopedDb, approver: Approver, weekId: string) {
  return (await loadHourApprovals(db, approver)).find((w) => w.weekId === weekId) ?? null;
}

/**
 * The "submeteu a semana" (submitted the week) notifications leave the bell of anyone with nothing
 * left to decide in that week (they decided, or someone else decided for them).
 */
async function resolveWeekNotifications(db: ScopedDb, weekId: string, now: Date) {
  const open = await db.notification.findMany({
    where: { entityId: weekId, type: "HOURS_SUBMITTED", resolvedAt: null },
    select: { id: true, recipient: { select: { id: true, access: true } } },
  });
  for (const notification of open) {
    const approver = { memberId: notification.recipient.id, role: notification.recipient.access };
    const week = await visibleWeek(db, approver, weekId);
    if (!week?.lines.some((l) => l.status === "SUBMITTED")) {
      await db.notification.update({ where: { id: notification.id }, data: { resolvedAt: now } });
    }
  }
}

const rejectSchema = z.object({
  weekId: z.string().min(1),
  lineId: z.string().min(1),
  note: z.string(),
});

/** Reject a line, with a mandatory note; the submitter is told at once, with the note. */
export async function rejectLineAction(input: unknown): Promise<DecisionResult> {
  const ctx = await approverCtx();
  const parsed = rejectSchema.safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  const note = noteSchema.safeParse(parsed.data.note);
  if (!note.success) return { ok: false, error: "noteRequired" };

  const db = forCompany(ctx.companyId);
  const approver = { memberId: ctx.memberId, role: ctx.role };
  const week = await visibleWeek(db, approver, parsed.data.weekId);
  const line = week?.lines.find((l) => l.lineId === parsed.data.lineId);
  if (!week || !line || line.status !== "SUBMITTED") return { ok: false, error: "notFound" };

  const now = new Date();
  const done = await decideOnce(() =>
    db.$transaction(async (tx) => {
      await lockWeek(tx, week.weekId, week.monday);
      // The rejected days open on every line until the person submits again, so that hours can be
      // moved from one phase to another.
      const rejected = await tx.timeEntry.findMany({
        where: { lineId: line.lineId, status: "SUBMITTED" },
        select: { date: true },
      });
      if (rejected.length === 0) throw new AlreadyDecided();
      await tx.timesheetWeek.update({
        where: { id: week.weekId },
        data: { reopenedDates: { push: rejected.map((e) => e.date) } },
      });
      await tx.timeEntry.updateMany({
        where: { lineId: line.lineId, status: "SUBMITTED" },
        data: {
          status: "REJECTED",
          decisionNote: note.data,
          decidedById: ctx.memberId,
          decidedAt: now,
        },
      });
      await tx.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          entityType: "TimesheetLine",
          entityId: line.lineId,
          action: "timesheet.lineRejected",
          after: { weekId: week.weekId, note: note.data },
        },
      });
      await tx.notification.create({
        data: {
          companyId: ctx.companyId,
          recipientId: week.memberId,
          type: "HOURS_REJECTED",
          entityType: "TimesheetWeek",
          entityId: week.weekId,
          data: { by: ctx.memberId, week: isoWeek(week.monday).week, lines: 1, note: note.data },
        },
      });
    }),
  );
  if (done === "alreadyDecided") return { ok: false, error: "notFound" };
  await resolveWeekNotifications(db, week.weekId, now);
  warnByEmail([week.memberId]);
  return { ok: true };
}

/**
 * Approve the week (or the remaining lines): the pending lines this person sees, with the hourly
 * cost stored (the phase's; for internal activities, the base one), who and when. The week only
 * becomes approved when every line is approved; the submitter is then told ("approved by" whoever
 * made the last approval).
 */
export async function approveWeekAction(input: unknown): Promise<DecisionResult> {
  const ctx = await approverCtx();
  const parsed = z.object({ weekId: z.string().min(1) }).safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  const db = forCompany(ctx.companyId);
  const approver = { memberId: ctx.memberId, role: ctx.role };
  const week = await visibleWeek(db, approver, parsed.data.weekId);
  const lines = week?.lines.filter((l) => l.status === "SUBMITTED") ?? [];
  if (!week || lines.length === 0) return { ok: false, error: "notFound" };

  const now = new Date();
  const weekApproved = await decideOnce(() =>
    db.$transaction(async (tx) => {
      await lockWeek(tx, week.weekId, week.monday);
      const [member, rates] = await Promise.all([
        tx.member.findUniqueOrThrow({ where: { id: week.memberId } }),
        tx.phaseMember.findMany({ where: { memberId: week.memberId } }),
      ]);
      const rate = new Map(rates.map((r) => [r.phaseId, r.rateCents]));
      const entries = await tx.timeEntry.findMany({
        where: { lineId: { in: lines.map((l) => l.lineId) }, status: "SUBMITTED" },
      });
      // Every line this person saw as pending has to still be pending: if someone else approved or
      // rejected one meanwhile, nothing is approved.
      if (lines.some((l) => !entries.some((e) => e.lineId === l.lineId)))
        throw new AlreadyDecided();
      for (const entry of entries) {
        // Only if it is still submitted: an unlock approved at the same time (which does not go
        // through the week lock) may have returned it to draft meanwhile.
        const { count } = await tx.timeEntry.updateMany({
          where: { id: entry.id, status: "SUBMITTED" },
          data: {
            status: "APPROVED",
            decidedById: ctx.memberId,
            decidedAt: now,
            decisionNote: null,
            approvedRateCents:
              (entry.phaseId ? rate.get(entry.phaseId) : undefined) ?? member.baseRateCents,
          },
        });
        if (count === 0) throw new AlreadyDecided();
      }
      await tx.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          entityType: "TimesheetWeek",
          entityId: week.weekId,
          action: "timesheet.linesApproved",
          after: { lines: lines.map((l) => l.lineId), entries: entries.length },
        },
      });

      // Fully approved: no pending or rejected hour in the whole week.
      const open = await tx.timeEntry.count({
        where: {
          line: { weekId: week.weekId },
          status: { in: ["DRAFT", "SUBMITTED", "REJECTED"] },
        },
      });
      if (open > 0) return false;
      await tx.notification.create({
        data: {
          companyId: ctx.companyId,
          recipientId: week.memberId,
          type: "HOURS_APPROVED",
          entityType: "TimesheetWeek",
          entityId: week.weekId,
          data: { by: ctx.memberId, week: isoWeek(week.monday).week },
        },
      });
      return true;
    }),
  );
  if (weekApproved === "alreadyDecided") return { ok: false, error: "notFound" };
  await resolveWeekNotifications(db, week.weekId, now);
  // There is only a notification (and warning) when the whole week becomes approved.
  if (weekApproved) warnByEmail([week.memberId]);
  return { ok: true, weekApproved };
}

/** An unlock request this person decides, or null. */
async function visibleUnlock(db: ScopedDb, approver: Approver, id: string) {
  return (await loadUnlockApprovals(db, approver)).find((u) => u.id === id) ?? null;
}

/**
 * Decide an unlock: approved, the whole days go back to draft (every line) and lose the stored
 * hourly cost until approved again; refused, it requires a reason. The requester is told; the
 * request leaves the bell of everyone who could decide it.
 */
async function decideUnlock(
  input: unknown,
  decision: "APPROVED" | "REJECTED",
): Promise<DecisionResult> {
  const ctx = await approverCtx();
  const parsed = z.object({ id: z.string().min(1), note: z.string().optional() }).safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  const note = decision === "REJECTED" ? noteSchema.safeParse(parsed.data.note ?? "") : null;
  if (note && !note.success) return { ok: false, error: "noteRequired" };

  const db = forCompany(ctx.companyId);
  const request = await visibleUnlock(
    db,
    { memberId: ctx.memberId, role: ctx.role },
    parsed.data.id,
  );
  if (!request) return { ok: false, error: "notFound" };

  const now = new Date();
  const done = await decideOnce(() =>
    db.$transaction(async (tx) => {
      // Only if still pending: someone else may have decided meanwhile.
      const { count } = await tx.unlockRequest.updateMany({
        where: { id: request.id, status: "SUBMITTED" },
        data: {
          status: decision,
          decidedById: ctx.memberId,
          decidedAt: now,
          decisionNote: note?.data ?? null,
        },
      });
      if (count === 0) throw new AlreadyDecided();
      if (decision === "APPROVED") await reopenDays(tx, request.memberId, request.from, request.to);
      await tx.notification.updateMany({
        where: { entityId: request.id, type: "UNLOCK_REQUESTED", resolvedAt: null },
        data: { resolvedAt: now },
      });
      await tx.notification.create({
        data: {
          companyId: ctx.companyId,
          recipientId: request.memberId,
          type: "UNLOCK_DECIDED",
          entityType: "UnlockRequest",
          entityId: request.id,
          data: {
            by: ctx.memberId,
            decision,
            from: request.from,
            to: request.to,
            ...(note && { note: note.data }),
          },
        },
      });
      await tx.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          entityType: "UnlockRequest",
          entityId: request.id,
          action: decision === "APPROVED" ? "unlock.approved" : "unlock.rejected",
          before: { status: "SUBMITTED" },
          after: { status: decision, ...(note && { note: note.data }) },
        },
      });
    }),
  );
  if (done === "alreadyDecided") return { ok: false, error: "notFound" };
  // The unlocked week leaves Approvals: the "submeteu a semana" notice leaves the bell of whoever
  // was going to decide it. When it is submitted again, another one arrives.
  if (decision === "APPROVED") {
    const weeks = await db.timesheetWeek.findMany({
      where: {
        memberId: request.memberId,
        weekStart: {
          gte: new Date(`${mondayOf(request.from)}T00:00:00Z`),
          lte: new Date(`${request.to}T00:00:00Z`),
        },
      },
      select: { id: true },
    });
    for (const week of weeks) await resolveWeekNotifications(db, week.id, now);
  }
  warnByEmail([request.memberId]);
  return { ok: true };
}

export async function approveUnlockAction(input: unknown): Promise<DecisionResult> {
  return decideUnlock(input, "APPROVED");
}

export async function rejectUnlockAction(input: unknown): Promise<DecisionResult> {
  return decideUnlock(input, "REJECTED");
}

/**
 * Decide a vacation or absence request (admin only). Approved, the days count (vacation leaves the
 * balance, the grid fills them in); refused, it requires a reason and the days become free
 * (vacation returns to the balance; an absence line can be corrected again).
 */
async function decideAbsence(
  input: unknown,
  decision: "APPROVED" | "REJECTED",
): Promise<DecisionResult> {
  const ctx = await approverCtx();
  const parsed = z.object({ id: z.string().min(1), note: z.string().optional() }).safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  const note = decision === "REJECTED" ? noteSchema.safeParse(parsed.data.note ?? "") : null;
  if (note && !note.success) return { ok: false, error: "noteRequired" };

  const db = forCompany(ctx.companyId);
  const approver = { memberId: ctx.memberId, role: ctx.role };
  const request = (await loadAbsenceApprovals(db, approver)).find((a) => a.id === parsed.data.id);
  if (!request) return { ok: false, error: "notFound" };

  const now = new Date();
  const done = await decideOnce(() =>
    db.$transaction(async (tx) => {
      // Only if still pending: someone else may have decided meanwhile.
      const { count } = await tx.absenceRequest.updateMany({
        where: { id: request.id, status: "SUBMITTED" },
        data: {
          status: decision,
          decidedById: ctx.memberId,
          decidedAt: now,
          decisionNote: note?.data ?? null,
        },
      });
      if (count === 0) throw new AlreadyDecided();
      // Vacation refused with days in an already submitted week: those days open so the person can
      // record hours (decided on 14 Nov 2026).
      if (decision === "REJECTED" && request.vacation) {
        const days = await tx.absence.findMany({
          where: { requestId: request.id, status: "SUBMITTED" },
          select: { date: true },
        });
        await reopenIfSubmitted(
          tx,
          request.memberId,
          days.map((a) => a.date.toISOString().slice(0, 10) as IsoDate),
        );
      }
      // A refused grid absence opens its days in the already submitted week, like a rejected line.
      if (decision === "REJECTED") {
        const fromGrid = await tx.absence.findMany({
          where: { requestId: request.id, status: "SUBMITTED", lineId: { not: null } },
          select: { date: true, line: { select: { weekId: true, week: true } } },
        });
        const weekId = fromGrid[0]?.line?.weekId;
        if (weekId && fromGrid[0].line!.week.submittedAt) {
          await tx.timesheetWeek.update({
            where: { id: weekId },
            data: { reopenedDates: { push: fromGrid.map((a) => a.date) } },
          });
        }
      }
      await tx.absence.updateMany({
        where: { requestId: request.id, status: "SUBMITTED" },
        data: { status: decision },
      });
      await tx.notification.updateMany({
        where: { entityId: request.id, type: "ABSENCE_REQUESTED", resolvedAt: null },
        data: { resolvedAt: now },
      });
      await tx.notification.create({
        data: {
          companyId: ctx.companyId,
          recipientId: request.memberId,
          type: "ABSENCE_DECIDED",
          entityType: "AbsenceRequest",
          entityId: request.id,
          data: {
            by: ctx.memberId,
            decision,
            from: request.from,
            to: request.to,
            ...(note && { note: note.data }),
          },
        },
      });
      await tx.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          entityType: "AbsenceRequest",
          entityId: request.id,
          action: decision === "APPROVED" ? "absence.approved" : "absence.rejected",
          before: { status: "SUBMITTED" },
          after: { status: decision, ...(note && { note: note.data }) },
        },
      });
    }),
  );
  if (done === "alreadyDecided") return { ok: false, error: "notFound" };
  warnByEmail([request.memberId]);
  return { ok: true };
}

export async function approveAbsenceAction(input: unknown): Promise<DecisionResult> {
  return decideAbsence(input, "APPROVED");
}

export async function rejectAbsenceAction(input: unknown): Promise<DecisionResult> {
  return decideAbsence(input, "REJECTED");
}

/**
 * Decide a vacation unlock request (admin only, never their own). Approved, the days leave the
 * vacation, return to the balance and open in an already submitted week; refused, it requires a
 * reason and the days remain vacation.
 */
async function decideVacationUnlock(
  input: unknown,
  decision: "APPROVED" | "REJECTED",
): Promise<DecisionResult> {
  const ctx = await approverCtx();
  const parsed = z.object({ id: z.string().min(1), note: z.string().optional() }).safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  const note = decision === "REJECTED" ? noteSchema.safeParse(parsed.data.note ?? "") : null;
  if (note && !note.success) return { ok: false, error: "noteRequired" };

  const db = forCompany(ctx.companyId);
  const approver = { memberId: ctx.memberId, role: ctx.role };
  const request = (await loadVacationUnlockApprovals(db, approver)).find(
    (r) => r.id === parsed.data.id,
  );
  if (!request || !ctxCan(ctx, "absence.decide", { ownerMemberId: request.memberId })) {
    return { ok: false, error: "notFound" };
  }

  const now = new Date();
  const done = await decideOnce(() =>
    db.$transaction(async (tx) => {
      // The same lock as the request and the direct unlock: they go one at a time.
      await lockMember(tx, request.memberId);
      const { count } = await tx.vacationUnlockRequest.updateMany({
        where: { id: request.id, status: "SUBMITTED" },
        data: {
          status: decision,
          decidedById: ctx.memberId,
          decidedAt: now,
          decisionNote: note?.data ?? null,
        },
      });
      if (count === 0) throw new AlreadyDecided();
      if (decision === "APPROVED") await releaseVacationDays(tx, request.memberId, request.dates);
      await tx.notification.updateMany({
        where: { entityId: request.id, type: "VACATION_UNLOCK_REQUESTED", resolvedAt: null },
        data: { resolvedAt: now },
      });
      await tx.notification.create({
        data: {
          companyId: ctx.companyId,
          recipientId: request.memberId,
          type: "VACATION_UNLOCK_DECIDED",
          entityType: "VacationUnlockRequest",
          entityId: request.id,
          data: {
            by: ctx.memberId,
            decision,
            from: request.from,
            to: request.to,
            ...(note && { note: note.data }),
          },
        },
      });
      await tx.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          entityType: "VacationUnlockRequest",
          entityId: request.id,
          action: decision === "APPROVED" ? "vacationUnlock.approved" : "vacationUnlock.rejected",
          before: { status: "SUBMITTED" },
          after: { status: decision, ...(note && { note: note.data }) },
        },
      });
    }),
  );
  if (done === "alreadyDecided") return { ok: false, error: "notFound" };
  warnByEmail([request.memberId]);
  return { ok: true };
}

export async function approveVacationUnlockAction(input: unknown): Promise<DecisionResult> {
  return decideVacationUnlock(input, "APPROVED");
}

export async function rejectVacationUnlockAction(input: unknown): Promise<DecisionResult> {
  return decideVacationUnlock(input, "REJECTED");
}
