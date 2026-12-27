import "server-only";
import type { ApprovalStatus } from "@/generated/prisma/client";
import {
  checkWeek,
  gridDays,
  weeklyHoursOn,
  type GridDay,
  type Schedule,
  type TimesheetSettings,
  type VacationDay,
  type WeekCheck,
} from "@/lib/calc";
import { addDays, yearOf, type IsoDate } from "@/lib/dates";
import { blockedCalendar, loadCalendar } from "./calendar";
import type { ScopedDb } from "./scoped";

// A person's weekly grid (Main.dc.html): lines, hours per day, blocked days, statuses and the lines
// they can add. Always reads with the company-scoped client.

const VACATION = "VACATION";
const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);
const day = (date: IsoDate) => new Date(`${date}T00:00:00Z`);

export type LineKind = "phase" | "internal" | "absence";

/** What a line records: a project phase, an internal activity or an absence type. */
export type LineTarget =
  | { kind: "phase"; phaseId: string; projectCode: string; projectName: string; phaseName: string }
  | { kind: "internal"; internalActivityId: string; name: string }
  | { kind: "absence"; absenceTypeId: string; name: string };

export type GridCell = { date: IsoDate; tenths: number; status: ApprovalStatus | null };

export type GridLine = {
  id: string;
  target: LineTarget;
  cells: GridCell[];
  totalTenths: number;
  /** DRAFT with no submitted hours; REJECTED if any hour was rejected. */
  status: LineStatus;
  /** Rejection notes (from the PM or the admin). */
  rejectionNotes: string[];
};

export type WeekStatus = "DRAFT" | "SUBMITTED" | "APPROVED" | "REJECTED";
/** CANCELLED only applies to calendar vacation, which is never in a grid line. */
export type LineStatus = Exclude<ApprovalStatus, "CANCELLED">;

export type WeekView = {
  monday: IsoDate;
  weekId: string | null;
  status: WeekStatus;
  submittedAt: Date | null;
  weeklyTenths: number;
  settings: TimesheetSettings;
  days: GridDay[];
  lines: GridLine[];
  /** Days the person can type in (week not submitted, or unlocked days). */
  editableDays: IsoDate[];
  /** Unlock requests for this week waiting for a decision. */
  pendingUnlocks: { from: IsoDate; to: IsoDate }[];
  check: WeekCheck;
};

async function loadSettings(db: ScopedDb): Promise<TimesheetSettings> {
  const settings = await db.companySettings.findFirst();
  return {
    weekendEntryAllowed: settings?.weekendEntryAllowed ?? false,
    weekendCountsAsOvertime: settings?.weekendCountsAsOvertime ?? false,
    overtimeAllowed: settings?.overtimeAllowed ?? true,
    maxDailyHoursTenths: settings?.maxDailyHoursTenths ?? 100,
  };
}

/** Company and personal working times, to know the weekly hours on any day. */
export async function loadSchedules(db: ScopedDb, memberId: string) {
  const changes = await db.scheduleChange.findMany({
    where: { OR: [{ memberId: null }, { memberId }] },
  });
  const toSchedule = (c: (typeof changes)[number]): Schedule => ({
    weeklyHoursTenths: c.weeklyHoursTenths,
    effectiveFrom: toIso(c.effectiveFrom),
  });
  const company = changes.filter((c) => c.memberId === null).map(toSchedule);
  const own = changes.filter((c) => c.memberId === memberId).map(toSchedule);
  return (date: IsoDate) => weeklyHoursOn(date, company, own);
}

async function loadWeeklyHours(db: ScopedDb, memberId: string, monday: IsoDate) {
  return (await loadSchedules(db, memberId))(monday);
}

/** Status of a line, from the recorded hours. */
function lineStatus(statuses: ApprovalStatus[]): LineStatus {
  if (statuses.includes("REJECTED")) return "REJECTED";
  if (statuses.length === 0 || statuses.includes("DRAFT")) return "DRAFT";
  if (statuses.every((s) => s === "APPROVED")) return "APPROVED";
  return "SUBMITTED";
}

function weekStatus(submittedAt: Date | null, lines: GridLine[]): WeekStatus {
  if (!submittedAt) return "DRAFT";
  const withHours = lines.filter((l) => l.totalTenths > 0);
  if (withHours.some((l) => l.status === "REJECTED")) return "REJECTED";
  if (withHours.length > 0 && withHours.every((l) => l.status === "APPROVED")) return "APPROVED";
  return "SUBMITTED";
}

/** A person's week starting on `monday` (ISO Monday). */
export async function loadWeek(db: ScopedDb, memberId: string, monday: IsoDate): Promise<WeekView> {
  const sunday = addDays(monday, 6);
  const range = { gte: day(monday), lte: day(sunday) };

  const [settings, weeklyTenths, calendar, vacations, week, unlocks] = await Promise.all([
    loadSettings(db),
    loadWeeklyHours(db, memberId, monday),
    loadCalendar(db),
    db.absence.findMany({
      where: {
        memberId,
        date: range,
        status: { in: ["APPROVED", "SUBMITTED"] },
        absenceType: { systemKey: VACATION },
      },
      select: { date: true, status: true },
    }),
    db.timesheetWeek.findUnique({
      where: { memberId_weekStart: { memberId, weekStart: day(monday) } },
      include: {
        lines: {
          orderBy: { position: "asc" },
          include: {
            phase: { include: { project: true } },
            internalActivity: true,
            absenceType: true,
            timeEntries: true,
            absences: true,
            // Refused absence: the note is on the request.
            absenceRequests: {
              where: { status: "REJECTED" },
              select: { decisionNote: true },
              orderBy: { decidedAt: "desc" },
            },
          },
        },
      },
    }),
    db.unlockRequest.findMany({
      where: {
        memberId,
        status: { in: ["APPROVED", "SUBMITTED"] },
        startDate: { lte: day(sunday) },
        endDate: { gte: day(monday) },
      },
      select: { startDate: true, endDate: true, closedAt: true, status: true },
    }),
  ]);

  const days = gridDays({
    monday,
    weeklyTenths,
    settings,
    calendar: blockedCalendar(calendar, [yearOf(monday), yearOf(sunday)]),
    vacations: vacations.map((v): VacationDay => ({
      date: toIso(v.date),
      status: v.status as VacationDay["status"],
    })),
  });

  const lines: GridLine[] = (week?.lines ?? []).map((line) => {
    const target: LineTarget = line.phase
      ? {
          kind: "phase",
          phaseId: line.phase.id,
          projectCode: line.phase.project.code,
          projectName: line.phase.project.name,
          phaseName: line.phase.name,
        }
      : line.internalActivity
        ? {
            kind: "internal",
            internalActivityId: line.internalActivity.id,
            name: line.internalActivity.name,
          }
        : { kind: "absence", absenceTypeId: line.absenceType!.id, name: line.absenceType!.name };
    // Project and activity hours in TimeEntry; absences in Absence.
    const records = [
      ...line.timeEntries.map((e) => ({
        date: toIso(e.date),
        tenths: e.hoursTenths,
        status: e.status,
        note: e.status === "REJECTED" ? e.decisionNote : null,
      })),
      ...line.absences.map((a) => ({
        date: toIso(a.date),
        tenths: a.hoursTenths,
        status: a.status,
        note: null,
      })),
    ];
    const byDate = new Map(records.map((r) => [r.date, r]));
    const cells = days.map(({ date }) => ({
      date,
      tenths: byDate.get(date)?.tenths ?? 0,
      status: byDate.get(date)?.status ?? null,
    }));
    const withHours = records.filter((r) => r.tenths > 0);
    return {
      id: line.id,
      target,
      cells,
      totalTenths: cells.reduce((sum, c) => sum + c.tenths, 0),
      status: lineStatus(withHours.map((r) => r.status)),
      rejectionNotes: [
        ...new Set([
          ...records.flatMap((r) => (r.note ? [r.note] : [])),
          ...(records.some((r) => r.status === "REJECTED")
            ? line.absenceRequests.flatMap((r) => (r.decisionNote ? [r.decisionNote] : []))
            : []),
        ]),
      ],
    };
  });

  const submittedAt = week?.submittedAt ?? null;
  // After submission, only the days of an approved unlock that is not closed yet (it closes when
  // the week is submitted again) accept hours.
  const unlocked = new Set(
    unlocks
      .filter((u) => u.status === "APPROVED" && submittedAt && !u.closedAt)
      .flatMap((u) =>
        days.filter((d) => d.date >= toIso(u.startDate) && d.date <= toIso(u.endDate)),
      )
      .map((d) => d.date),
  );
  // A rejected line opens its days on every line, like an unlock, so that the person can move hours
  // from one phase to another; they close on submitting again (decided on 6 Nov 2026; before, only
  // the rejected line could be changed). Stored in the week on rejection; cells still rejected also
  // count, for weeks rejected before that record existed.
  const rejected = new Set([
    ...(week?.reopenedDates ?? []).map(toIso),
    ...lines.flatMap((l) => l.cells.filter((c) => c.status === "REJECTED").map((c) => c.date)),
  ]);
  const entered = new Map<IsoDate, number>();
  for (const line of lines) {
    for (const cell of line.cells)
      entered.set(cell.date, (entered.get(cell.date) ?? 0) + cell.tenths);
  }
  // A blocked day (public holiday, vacation) left with hours opens only so they can be set to 0.
  const editableDays = days
    .filter(
      (d) =>
        (d.maxTenths > 0 || (entered.get(d.date) ?? 0) > 0) &&
        (!submittedAt || unlocked.has(d.date) || rejected.has(d.date)),
    )
    .map((d) => d.date);

  return {
    monday,
    weekId: week?.id ?? null,
    status: weekStatus(submittedAt, lines),
    submittedAt,
    weeklyTenths,
    settings,
    days,
    lines,
    editableDays,
    pendingUnlocks: unlocks
      .filter((u) => u.status === "SUBMITTED")
      .map((u) => ({ from: toIso(u.startDate), to: toIso(u.endDate) })),
    check: checkWeek(days, entered, weeklyTenths),
  };
}

export type LineOption = LineTarget;

/**
 * The lines the person can add (Add project): active phases of active projects whose team they are
 * in, internal activities and absence types (without vacation, which is requested in the calendar).
 * Leaves out the ones already in the week.
 */
export async function loadLineOptions(
  db: ScopedDb,
  memberId: string,
  existing: readonly LineTarget[] = [],
): Promise<{ phases: LineOption[]; internal: LineOption[]; absences: LineOption[] }> {
  const [teams, activities, absenceTypes] = await Promise.all([
    db.phaseMember.findMany({
      where: { memberId, phase: { status: "ACTIVE", project: { status: "ACTIVE" } } },
      include: { phase: { include: { project: true } } },
    }),
    db.internalActivity.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" } }),
    db.absenceType.findMany({
      where: { archivedAt: null, OR: [{ systemKey: null }, { systemKey: { not: VACATION } }] },
      orderBy: { name: "asc" },
    }),
  ]);
  const taken = new Set(existing.map(targetKey));
  const fresh = (option: LineOption) => !taken.has(targetKey(option));

  return {
    phases: teams
      .map(({ phase }): LineOption => ({
        kind: "phase",
        phaseId: phase.id,
        projectCode: phase.project.code,
        projectName: phase.project.name,
        phaseName: phase.name,
      }))
      .sort((a, b) => key(a).localeCompare(key(b)))
      .filter(fresh),
    internal: activities
      .map((a): LineOption => ({ kind: "internal", internalActivityId: a.id, name: a.name }))
      .filter(fresh),
    absences: absenceTypes
      .map((t): LineOption => ({ kind: "absence", absenceTypeId: t.id, name: t.name }))
      .filter(fresh),
  };
}

const key = (option: LineOption) =>
  option.kind === "phase" ? `${option.projectCode} ${option.phaseName}` : option.name;

/** Identifies what the line records, so that lines are not repeated in the same week. */
export function targetKey(target: LineTarget): string {
  if (target.kind === "phase") return `phase:${target.phaseId}`;
  if (target.kind === "internal") return `internal:${target.internalActivityId}`;
  return `absence:${target.absenceTypeId}`;
}
