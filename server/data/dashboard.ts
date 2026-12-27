import "server-only";
import { costCents, sortProjects, type ProjectOrder } from "@/lib/calc";
import { addDays, isoWeek, mondayOf, type IsoDate } from "@/lib/dates";
import { loadCompanySummary, type CompanySummary, type ProjectSummary } from "./figures";
import type { ScopedDb } from "./scoped";

// Dashboard (Dashboard.dc.html and DashboardProjeto.dc.html; Phase 7 decisions). The numbers come
// from `loadCompanySummary`; here the sorting, the team, the team member's record and the
// cumulative cost per week are added. The caller has already checked the permissions.

const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);

export type DashboardRow = ProjectSummary & { pmNames: string[] };

export type Overview = Omit<CompanySummary, "projects"> & { projects: DashboardRow[] };

/** Overview: every active project, or one PM's, already sorted. */
export async function loadOverview(
  db: ScopedDb,
  reference: IsoDate,
  { managedBy, order }: { managedBy?: string; order: ProjectOrder },
): Promise<Overview> {
  const summary = await loadCompanySummary(db, reference, { managedBy });
  const rows = summary.projects.map((p) => ({ ...p, pmNames: p.pms.map((pm) => pm.name) }));
  return { ...summary, projects: sortProjects(rows, order) };
}

/** Who is PM of at least one active project ("Por PM" switcher), in alphabetical order. */
export async function dashboardPms(db: ScopedDb) {
  const managers = await db.projectManager.findMany({
    where: { project: { status: "ACTIVE" } },
    include: { member: { include: { user: { select: { name: true } } } } },
  });
  const byId = new Map(managers.map((m) => [m.memberId, m.member.user.name]));
  return [...byId]
    .map(([memberId, name]) => ({ memberId, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt"));
}

/** Projects the person can open (list in the "Projeto" switcher). */
export async function dashboardProjects(db: ScopedDb, managedBy?: string) {
  return db.project.findMany({
    where: {
      status: "ACTIVE",
      ...(managedBy && { managers: { some: { memberId: managedBy } } }),
    },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true },
  });
}

export type TeamRow = {
  memberId: string;
  name: string;
  jobTitle: string;
  isPm: boolean;
  hoursTenths: number;
  costCents: number;
  /**
   * Hourly cost in the most recent active phase they are in (or in the last phase, if there is
   * none).
   */
  rateCents: number | null;
  /** Remaining hours if it is only this person: project B ÷ their hourly cost. */
  aloneHours: number | null;
};

export type ProfileLine = {
  projectCode: string;
  projectName: string;
  phaseName: string;
  hoursTenths: number;
  rateCents: number;
};

export type MemberProfile = {
  memberId: string;
  name: string;
  jobTitle: string;
  isPm: boolean;
  baseRateCents: number;
  lines: ProfileLine[];
};

export type WeekPoint = {
  monday: IsoDate;
  week: number;
  /** Cumulative approved cost up to the end of this week. */
  cumulativeCents: number;
};

export type ProjectDashboard = {
  reference: IsoDate;
  pace: CompanySummary["pace"];
  project: ProjectSummary;
  /** V · (1 − m) of the project: the available budget line in the chart. */
  spendableCents: number;
  team: TeamRow[];
  profiles: MemberProfile[];
  weeks: WeekPoint[];
  /** Pending cost for the current week only: the last dashed stretch of the chart. */
  chartPendingCents: number;
};

/**
 * Project view. `profileScope`: which projects the record shows lines from (the admin sees all; the
 * PM only their own).
 */
export async function loadProjectDashboard(
  db: ScopedDb,
  reference: IsoDate,
  projectId: string,
  profileScope: { managedBy?: string },
): Promise<ProjectDashboard | null> {
  const summary = await loadCompanySummary(db, reference, { projectId });
  const project = summary.projects[0];
  if (!project) return null;
  const phaseIds = project.phases.map((ph) => ph.id);
  const pmIds = new Set(project.pms.map((pm) => pm.memberId));

  // Pending in the current week, for the last dashed stretch of the chart (that week only; the KPI
  // shows all of them): at the phase's current hourly cost, like the pending cost.
  const monday = mondayOf(reference);
  const [teams, entries, pendingThisWeek] = await Promise.all([
    db.phaseMember.findMany({
      where: { phaseId: { in: phaseIds } },
      include: {
        phase: { select: { status: true, createdAt: true } },
        member: { include: { user: { select: { name: true } } } },
      },
    }),
    db.timeEntry.findMany({
      where: { phaseId: { in: phaseIds }, status: "APPROVED" },
      select: { memberId: true, date: true, hoursTenths: true, approvedRateCents: true },
    }),
    db.timeEntry.findMany({
      where: {
        phaseId: { in: phaseIds },
        status: "SUBMITTED",
        date: {
          gte: new Date(`${monday}T00:00:00Z`),
          lte: new Date(`${addDays(monday, 6)}T00:00:00Z`),
        },
      },
      select: { memberId: true, phaseId: true, hoursTenths: true },
    }),
  ]);
  const rateOf = new Map(teams.map((t) => [`${t.phaseId}:${t.memberId}`, t.rateCents]));
  const chartPendingCents = costCents(
    pendingThisWeek.map((e) => ({
      hoursTenths: e.hoursTenths,
      rateCents: rateOf.get(`${e.phaseId}:${e.memberId}`) ?? 0,
    })),
  );

  // Team: people with approved hours and people in a team with no hours yet.
  const memberIds = [
    ...new Set([...teams.map((t) => t.memberId), ...entries.map((e) => e.memberId)]),
  ];
  const members = await db.member.findMany({
    where: { id: { in: memberIds } },
    include: { user: { select: { name: true } } },
  });
  const team: TeamRow[] = members.map((member) => {
    const own = entries.filter((e) => e.memberId === member.id);
    const places = teams
      .filter((t) => t.memberId === member.id)
      .sort(
        (a, b) =>
          Number(b.phase.status === "ACTIVE") - Number(a.phase.status === "ACTIVE") ||
          b.phase.createdAt.getTime() - a.phase.createdAt.getTime(),
      );
    const rateCents = places[0]?.rateCents ?? null;
    return {
      memberId: member.id,
      name: member.user.name,
      jobTitle: member.jobTitle,
      isPm: pmIds.has(member.id),
      hoursTenths: own.reduce((sum, e) => sum + e.hoursTenths, 0),
      costCents: costCents(
        own.map((e) => ({ hoursTenths: e.hoursTenths, rateCents: e.approvedRateCents! })),
      ),
      rateCents,
      aloneHours: rateCents ? project.figures.availableCents / rateCents : null,
    };
  });
  team.sort((a, b) => b.hoursTenths - a.hoursTenths || a.name.localeCompare(b.name, "pt"));

  return {
    reference: summary.reference,
    pace: summary.pace,
    project,
    spendableCents: project.figures.availableCents + project.figures.costCents,
    team,
    profiles: await loadProfiles(db, team, pmIds, profileScope, project.code),
    weeks: weeklyCost(entries, reference),
    chartPendingCents,
  };
}

/** Record of each person in the team: approved hours per project, phase and hourly cost. */
async function loadProfiles(
  db: ScopedDb,
  team: TeamRow[],
  pmIds: ReadonlySet<string>,
  scope: { managedBy?: string },
  /** The open project appears first, as in the prototype. */
  firstCode: string,
): Promise<MemberProfile[]> {
  const ids = team.map((t) => t.memberId);
  const [members, entries] = await Promise.all([
    db.member.findMany({ where: { id: { in: ids } }, select: { id: true, baseRateCents: true } }),
    db.timeEntry.findMany({
      where: {
        memberId: { in: ids },
        status: "APPROVED",
        // Project hours only (internal activities have no phase).
        phaseId: { not: null },
        ...(scope.managedBy && {
          phase: { is: { project: { managers: { some: { memberId: scope.managedBy } } } } },
        }),
      },
      select: {
        memberId: true,
        hoursTenths: true,
        approvedRateCents: true,
        phase: {
          select: {
            name: true,
            createdAt: true,
            project: { select: { code: true, name: true } },
          },
        },
      },
    }),
  ]);
  const base = new Map(members.map((m) => [m.id, m.baseRateCents]));

  return team.map((person) => {
    const lines = new Map<string, { line: ProfileLine; order: string }>();
    for (const entry of entries.filter((e) => e.memberId === person.memberId)) {
      const phase = entry.phase!;
      const key = `${phase.project.code}|${phase.name}|${entry.approvedRateCents}`;
      const found = lines.get(key) ?? {
        line: {
          projectCode: phase.project.code,
          projectName: phase.project.name,
          phaseName: phase.name,
          hoursTenths: 0,
          rateCents: entry.approvedRateCents!,
        },
        order: `${phase.project.code === firstCode ? 0 : 1}|${phase.project.code}|${phase.createdAt.toISOString()}`,
      };
      found.line.hoursTenths += entry.hoursTenths;
      lines.set(key, found);
    }
    return {
      memberId: person.memberId,
      name: person.name,
      jobTitle: person.jobTitle,
      isPm: pmIds.has(person.memberId),
      baseRateCents: base.get(person.memberId) ?? 0,
      lines: [...lines.values()]
        .sort((a, b) => a.order.localeCompare(b.order) || a.line.rateCents - b.line.rateCents)
        .map((l) => l.line),
    };
  });
}

/**
 * Cumulative approved cost per week, from the first week with hours to the current one (the last
 * one includes approved hours from future weeks).
 */
function weeklyCost(
  entries: { date: Date; hoursTenths: number; approvedRateCents: number | null }[],
  reference: IsoDate,
): WeekPoint[] {
  if (entries.length === 0) return [];
  const byWeek = new Map<IsoDate, { hoursTenths: number; rateCents: number }[]>();
  for (const e of entries) {
    const monday = mondayOf(toIso(e.date));
    const list = byWeek.get(monday) ?? [];
    list.push({ hoursTenths: e.hoursTenths, rateCents: e.approvedRateCents! });
    byWeek.set(monday, list);
  }
  const weeks = [...byWeek.keys()].sort();
  const last = mondayOf(reference);
  const first = weeks[0]! < last ? weeks[0]! : last;
  const points: WeekPoint[] = [];
  let raw = 0;
  const costOf = (monday: IsoDate) =>
    (byWeek.get(monday) ?? []).reduce((sum, l) => sum + l.hoursTenths * l.rateCents, 0);
  for (let monday = first; monday <= last; monday = addDays(monday, 7)) {
    // Adds up in tenths of a cent and rounds only the total, as in the project cost.
    raw += costOf(monday);
    // Approved hours from future weeks go into the current week: the chart always ends at the
    // project cost.
    if (monday === last)
      raw += weeks.filter((w) => w > last).reduce((sum, w) => sum + costOf(w), 0);
    points.push({ monday, week: isoWeek(monday).week, cumulativeCents: Math.round(raw / 10) });
  }
  return points;
}

export type ApprovedHoursRow = {
  name: string;
  monday: IsoDate;
  week: number;
  phaseName: string;
  hoursTenths: number;
  rateCents: number;
  costCents: number;
};

/** The project's approved hours per person, week, phase and hourly cost (Excel sheet). */
export async function loadApprovedHours(
  db: ScopedDb,
  projectId: string,
): Promise<ApprovedHoursRow[]> {
  const entries = await db.timeEntry.findMany({
    where: { status: "APPROVED", phase: { is: { projectId } } },
    select: {
      date: true,
      hoursTenths: true,
      approvedRateCents: true,
      memberId: true,
      phaseId: true,
      phase: { select: { name: true, createdAt: true } },
      member: { select: { user: { select: { name: true } } } },
    },
  });
  const rows = new Map<string, { row: ApprovedHoursRow; phaseOrder: number }>();
  for (const e of entries) {
    const monday = mondayOf(toIso(e.date));
    const name = e.member.user.name;
    // By id: two people or phases with the same name are not merged.
    const key = `${e.memberId}|${monday}|${e.phaseId}|${e.approvedRateCents}`;
    const found = rows.get(key) ?? {
      row: {
        name,
        monday,
        week: isoWeek(monday).week,
        phaseName: e.phase!.name,
        hoursTenths: 0,
        rateCents: e.approvedRateCents!,
        costCents: 0,
      },
      phaseOrder: e.phase!.createdAt.getTime(),
    };
    found.row.hoursTenths += e.hoursTenths;
    rows.set(key, found);
  }
  return [...rows.values()]
    .sort(
      (a, b) =>
        a.row.name.localeCompare(b.row.name, "pt") ||
        a.row.monday.localeCompare(b.row.monday) ||
        a.phaseOrder - b.phaseOrder,
    )
    .map(({ row }) => ({
      ...row,
      costCents: costCents([{ hoursTenths: row.hoursTenths, rateCents: row.rateCents }]),
    }));
}
