import "server-only";
import type { ApprovalStatus } from "@/generated/prisma/client";
import { vacationBalance } from "@/lib/calc";
import { can, roleHas } from "@/server/auth/permissions";
import { addDays, mondayOf, weekDays, yearOf, type IsoDate } from "@/lib/dates";
import type { ScopedDb } from "./scoped";
import { loadBaseOfYear } from "./vacation-balance";

// Approvals area (Aprovacoes.dc.html): what each person can decide, oldest first. Who decides what
// (docs/SPECIFICATION.md and Phase 5 decisions): the PM decides other people's work in the projects
// where they are PM; a PM's work in their own project, internal activities, vacation and absences
// are decided by the admin; the admin decides everything except their own work (already approved on
// submission).

const VACATION = "VACATION";
const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);

export type Approver = { memberId: string; role: "USER" | "PM" | "ADMIN" };

export type ApprovalLine = {
  /** Grid line (the hours of a phase or internal activity in that week). */
  lineId: string;
  /** Phase of a project or internal activity (no project). */
  kind: "phase" | "internal";
  title: string;
  /** Phase name (empty for internal activities). */
  sub: string;
  /** Hours per day (null: no entry on that day). */
  cells: { date: IsoDate; tenths: number | null }[];
  totalTenths: number;
  status: Extract<ApprovalStatus, "SUBMITTED" | "REJECTED">;
};

export type WeekSubmission = {
  weekId: string;
  memberId: string;
  name: string;
  monday: IsoDate;
  submittedAt: Date;
  /** The PM themselves in their own projects (the admin decides). */
  pmHours: boolean;
  days: IsoDate[];
  lines: ApprovalLine[];
};

export type UnlockItem = {
  id: string;
  memberId: string;
  name: string;
  from: IsoDate;
  to: IsoDate;
  monday: IsoDate;
  projectName: string;
  phaseName: string;
  reason: string;
  submittedAt: Date;
};

export type AbsenceItem = {
  id: string;
  memberId: string;
  name: string;
  vacation: boolean;
  typeName: string;
  from: IsoDate;
  to: IsoDate;
  days: number;
  /** Vacation: days available after the request (the request already counts as pending). */
  balanceAfter: number | null;
  /** Vacation: colleagues on vacation on those days. */
  overlap: string[];
  submittedAt: Date;
};

/** Request to unlock approved vacation. */
export type VacationUnlockItem = {
  id: string;
  memberId: string;
  name: string;
  dates: IsoDate[];
  from: IsoDate;
  to: IsoDate;
  reason: string;
  submittedAt: Date;
};

/** The PMs of each project in the company. */
export async function projectManagers(db: ScopedDb) {
  const rows = await db.projectManager.findMany({ select: { projectId: true, memberId: true } });
  const pms = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!pms.has(row.projectId)) pms.set(row.projectId, new Set());
    pms.get(row.projectId)!.add(row.memberId);
  }
  return pms;
}

/**
 * Who decides the work of `memberId` in a project (null: internal activity). The rule is in
 * server/auth/permissions.ts; here we only gather what it needs to know, from each project's PMs
 * (`pms`).
 */
export function decides(
  approver: Approver,
  pms: Map<string, Set<string>>,
  memberId: string,
  projectId: string | null,
  capability: "hours.approve" | "unlock.decide",
) {
  const managers = projectId ? pms.get(projectId) : undefined;
  const subject = {
    role: approver.role,
    memberId: approver.memberId,
    managedProjectIds: new Set(projectId && managers?.has(approver.memberId) ? [projectId] : []),
  };
  if (!projectId) return can(subject, "internal.approve", { ownerMemberId: memberId });
  return can(subject, capability, {
    projectId,
    ownerMemberId: memberId,
    ownerManagesProject: managers?.has(memberId) ?? false,
  });
}

/** Weeks with hours to decide, with only the lines that `approver` decides. */
export async function loadHourApprovals(
  db: ScopedDb,
  approver: Approver,
): Promise<WeekSubmission[]> {
  if (!roleHas(approver.role, "approvals.access")) return [];
  // Starts from the submitted hours (index by status) and only then loads those weeks: a chained
  // filter week → lines → hours was very slow with outdated statistics.
  const pending = await db.timeEntry.findMany({
    where: { status: "SUBMITTED", memberId: { not: approver.memberId } },
    select: { line: { select: { weekId: true } } },
    distinct: ["lineId"],
  });
  const weekIds = [...new Set(pending.map((e) => e.line.weekId))];
  const [pms, weeks] = await Promise.all([
    projectManagers(db),
    db.timesheetWeek.findMany({
      where: { id: { in: weekIds }, submittedAt: { not: null } },
      orderBy: { submittedAt: "asc" },
      include: {
        member: { select: { user: { select: { name: true } } } },
        lines: {
          orderBy: { position: "asc" },
          include: {
            phase: { include: { project: true } },
            internalActivity: true,
            timeEntries: true,
          },
        },
      },
    }),
  ]);

  // Approved unlocks still open (the person has not submitted again yet).
  const unlocks = await db.unlockRequest.findMany({
    where: {
      memberId: { in: [...new Set(weeks.map((w) => w.memberId))] },
      status: "APPROVED",
      closedAt: null,
    },
    select: { memberId: true, startDate: true, endDate: true },
  });

  const submissions: WeekSubmission[] = [];
  for (const week of weeks) {
    const monday = toIso(week.weekStart);
    // With unlocked days still open, the week leaves Approvals until the person submits it again:
    // otherwise the PM would approve hours they had just returned for correction (6 Nov 2026
    // trial). A rejected line being corrected does not hide it: another PM's lines are still to be
    // decided.
    const sunday = addDays(monday, 6);
    const unlocked = unlocks.some(
      (u) =>
        u.memberId === week.memberId && toIso(u.startDate) <= sunday && toIso(u.endDate) >= monday,
    );
    if (unlocked) continue;
    const lines = week.lines
      .filter((line) => !line.absenceTypeId)
      .filter((line) =>
        decides(approver, pms, week.memberId, line.phase?.projectId ?? null, "hours.approve"),
      )
      .map((line) => {
        const byDate = new Map(line.timeEntries.map((e) => [toIso(e.date), e]));
        const statuses = line.timeEntries.map((e) => e.status);
        const status: ApprovalLine["status"] | null = statuses.includes("SUBMITTED")
          ? "SUBMITTED"
          : statuses.includes("REJECTED")
            ? "REJECTED"
            : null;
        return {
          lineId: line.id,
          title: line.phase ? line.phase.project.name : line.internalActivity!.name,
          sub: line.phase ? line.phase.name : "",
          internal: !line.phase,
          byDate,
          status,
        };
      })
      .filter((line) => line.status !== null);
    // Only weeks with some line this person still has to decide.
    if (!lines.some((line) => line.status === "SUBMITTED")) continue;

    // Monday to Friday; the weekend only if it has hours.
    const days = weekDays(monday).filter(
      (date, i) => i < 5 || lines.some((line) => (line.byDate.get(date)?.hoursTenths ?? 0) > 0),
    );
    const projects = week.lines.flatMap((l) => (l.phase ? [l.phase.projectId] : []));
    submissions.push({
      weekId: week.id,
      memberId: week.memberId,
      name: week.member.user.name,
      monday,
      submittedAt: week.submittedAt!,
      pmHours: projects.some((p) => pms.get(p)?.has(week.memberId)),
      days,
      lines: lines.map((line) => {
        const cells = days.map((date) => ({
          date,
          tenths: line.byDate.get(date)?.hoursTenths ?? null,
        }));
        return {
          lineId: line.lineId,
          kind: line.internal ? ("internal" as const) : ("phase" as const),
          title: line.title,
          sub: line.sub,
          cells,
          totalTenths: cells.reduce((sum, c) => sum + (c.tenths ?? 0), 0),
          status: line.status!,
        };
      }),
    });
  }
  return submissions;
}

/** Unlock requests that `approver` decides. */
export async function loadUnlockApprovals(db: ScopedDb, approver: Approver): Promise<UnlockItem[]> {
  if (!roleHas(approver.role, "approvals.access")) return [];
  const [pms, requests] = await Promise.all([
    projectManagers(db),
    db.unlockRequest.findMany({
      where: { status: "SUBMITTED", memberId: { not: approver.memberId } },
      orderBy: { submittedAt: "asc" },
      include: {
        member: { select: { user: { select: { name: true } } } },
        phase: { include: { project: true } },
      },
    }),
  ]);
  return requests
    .filter((r) => decides(approver, pms, r.memberId, r.phase.projectId, "unlock.decide"))
    .map((r) => ({
      id: r.id,
      memberId: r.memberId,
      name: r.member.user.name,
      from: toIso(r.startDate),
      to: toIso(r.endDate),
      monday: mondayOf(toIso(r.startDate)),
      projectName: r.phase.project.name,
      phaseName: r.phase.name,
      reason: r.reason,
      submittedAt: r.submittedAt,
    }));
}

/** Vacation and absence requests (only the admin decides). */
export async function loadAbsenceApprovals(
  db: ScopedDb,
  approver: Approver,
): Promise<AbsenceItem[]> {
  if (!roleHas(approver.role, "absence.decide")) return [];
  const requests = await db.absenceRequest.findMany({
    where: { status: "SUBMITTED", memberId: { not: approver.memberId } },
    orderBy: { submittedAt: "asc" },
    include: {
      member: {
        select: { vacationBaseDays: true, user: { select: { name: true } } },
      },
      absenceType: true,
      absences: { select: { date: true } },
    },
  });

  const items: AbsenceItem[] = [];
  for (const request of requests) {
    const vacation = request.absenceType.systemKey === VACATION;
    const dates = request.absences.map((a) => a.date);
    let balanceAfter: number | null = null;
    let overlap: string[] = [];
    if (vacation) {
      const year = yearOf(toIso(request.startDate));
      const range = { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) };
      const [balance, own, colleagues] = await Promise.all([
        loadBaseOfYear(db, request.memberId, year, request.member.vacationBaseDays),
        db.absence.groupBy({
          by: ["status"],
          where: {
            memberId: request.memberId,
            date: range,
            status: { in: ["APPROVED", "SUBMITTED"] },
            absenceType: { systemKey: VACATION },
          },
          _count: true,
        }),
        db.absence.findMany({
          where: {
            memberId: { not: request.memberId },
            member: { status: "ACTIVE" },
            date: { in: dates },
            status: { in: ["APPROVED", "SUBMITTED"] },
            absenceType: { systemKey: VACATION },
          },
          select: { member: { select: { user: { select: { name: true } } } } },
        }),
      ]);
      const count = (status: string) => own.find((g) => g.status === status)?._count ?? 0;
      balanceAfter = vacationBalance({
        ...balance,
        approvedDays: count("APPROVED"),
        pendingDays: count("SUBMITTED"),
      }).availableDays;
      overlap = [...new Set(colleagues.map((c) => c.member.user.name))].sort((a, b) =>
        a.localeCompare(b),
      );
    }
    items.push({
      id: request.id,
      memberId: request.memberId,
      name: request.member.user.name,
      vacation,
      typeName: request.absenceType.name,
      from: toIso(request.startDate),
      to: toIso(request.endDate),
      days: dates.length,
      balanceAfter,
      overlap,
      submittedAt: request.submittedAt,
    });
  }
  return items;
}

/** Vacation unlock requests (only the admin decides, never their own). */
export async function loadVacationUnlockApprovals(
  db: ScopedDb,
  approver: Approver,
): Promise<VacationUnlockItem[]> {
  if (!roleHas(approver.role, "absence.decide")) return [];
  const requests = await db.vacationUnlockRequest.findMany({
    where: { status: "SUBMITTED", memberId: { not: approver.memberId } },
    orderBy: { submittedAt: "asc" },
    include: { member: { select: { user: { select: { name: true } } } } },
  });
  return requests.map((r) => {
    const dates = r.dates.map(toIso).sort();
    return {
      id: r.id,
      memberId: r.memberId,
      name: r.member.user.name,
      dates,
      from: dates[0],
      to: dates.at(-1)!,
      reason: r.reason,
      submittedAt: r.submittedAt,
    };
  });
}

export type ApprovalCounts = { hours: number; unlocks: number; absences: number; total: number };

/** Tab counters (and the one on the Approvals tab in the top bar). */
export async function countApprovals(db: ScopedDb, approver: Approver): Promise<ApprovalCounts> {
  if (!roleHas(approver.role, "approvals.access")) {
    return { hours: 0, unlocks: 0, absences: 0, total: 0 };
  }
  const pendingOfOthers = { status: "SUBMITTED" as const, memberId: { not: approver.memberId } };
  const decidesAbsences = roleHas(approver.role, "absence.decide");
  const [hours, unlocks, absenceRequests, vacationUnlocks] = await Promise.all([
    loadHourApprovals(db, approver),
    loadUnlockApprovals(db, approver),
    decidesAbsences ? db.absenceRequest.count({ where: pendingOfOthers }) : 0,
    // Vacation unlocks appear under "Férias e ausências" (vacation and absences; decided on 14 Nov
    // 2026).
    decidesAbsences ? db.vacationUnlockRequest.count({ where: pendingOfOthers }) : 0,
  ]);
  const absences = absenceRequests + vacationUnlocks;
  return {
    hours: hours.length,
    unlocks: unlocks.length,
    absences,
    total: hours.length + unlocks.length + absences,
  };
}
