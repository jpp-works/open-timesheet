import "server-only";
import {
  companyFigures,
  costCents,
  projectFigures,
  type CompanyFigures,
  type PhaseInput,
  type ProjectFigures,
} from "@/lib/calc";
import {
  calendarDays,
  previousCompleteWeeks,
  workdaysBetween,
  yearOf,
  type CompanyCalendar,
  type IsoDate,
} from "@/lib/dates";
import { loadCalendar } from "./calendar";
import type { ScopedDb } from "./scoped";

// The company's financial numbers, from the database (docs/SPECIFICATION.md, "Financial
// calculations"). Always reads through the company-scoped client.

const PACE_WEEKS = 4;
const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);

export type ProjectSummary = {
  id: string;
  code: string;
  name: string;
  client: string;
  targetMarginBp: number;
  pms: { memberId: string; name: string }[];
  /** The phases in the order of `figures.phases` (oldest to most recent). */
  phases: { id: string; name: string; createdAt: Date }[];
  figures: ProjectFigures;
};

/** Which projects are included: one PM's, or a single one. With nothing, all the active ones. */
export type SummaryScope = { managedBy?: string; projectId?: string };

export type CompanySummary = {
  reference: IsoDate;
  pace: { from: IsoDate; to: IsoDate; workdays: number };
  projects: ProjectSummary[];
  company: CompanyFigures;
};

/** Blocked days (public holidays and company days) in the given years. */
function blockedDays(calendar: CompanyCalendar, years: number[]) {
  return new Set(years.flatMap((year) => calendarDays(year, calendar).map((d) => d.date)));
}

/** The numbers of the active projects (all or those in scope) and the total, on day `reference`. */
export async function loadCompanySummary(
  db: ScopedDb,
  reference: IsoDate,
  scope: SummaryScope = {},
): Promise<CompanySummary> {
  const [settings, calendar, projects] = await Promise.all([
    db.companySettings.findFirst(),
    loadCalendar(db),
    db.project.findMany({
      where: {
        status: "ACTIVE",
        ...(scope.projectId && { id: scope.projectId }),
        ...(scope.managedBy && { managers: { some: { memberId: scope.managedBy } } }),
      },
      orderBy: { code: "asc" },
      include: {
        phases: { orderBy: { createdAt: "asc" }, include: { team: true } },
        managers: { include: { member: { include: { user: { select: { name: true } } } } } },
      },
    }),
  ]);

  const pace = previousCompleteWeeks(reference, PACE_WEEKS);
  const blocked = blockedDays(calendar, [...new Set([yearOf(pace.from), yearOf(pace.to)])]);
  const paceWorkdays = workdaysBetween(pace.from, pace.to, blocked).length;

  const phaseIds = projects.flatMap((p) => p.phases.map((ph) => ph.id));
  const entries = await db.timeEntry.findMany({
    where: { phaseId: { in: phaseIds }, status: { in: ["APPROVED", "SUBMITTED"] } },
    select: {
      phaseId: true,
      memberId: true,
      date: true,
      hoursTenths: true,
      status: true,
      approvedRateCents: true,
    },
  });

  const thresholds = settings
    ? { amberPct: settings.amberThresholdPct, redPct: settings.redThresholdPct }
    : undefined;

  const summaries = projects.map((project) => {
    const phases: PhaseInput[] = project.phases.map((phase) => {
      const rateOf = new Map(phase.team.map((m) => [m.memberId, m.rateCents]));
      const own = entries.filter((e) => e.phaseId === phase.id);
      // Approved hours: hourly cost stored on approval.
      const approved = own
        .filter((e) => e.status === "APPROVED")
        .map((e) => ({
          hoursTenths: e.hoursTenths,
          rateCents: e.approvedRateCents!,
          date: toIso(e.date),
        }));
      // Pending hours: a separate scenario, at the phase's current hourly cost.
      const pending = own
        .filter((e) => e.status === "SUBMITTED")
        .map((e) => ({ hoursTenths: e.hoursTenths, rateCents: rateOf.get(e.memberId) ?? 0 }));
      const recent = approved.filter((e) => e.date >= pace.from && e.date <= pace.to);
      return {
        status: phase.status === "ACTIVE" ? "active" : "closed",
        valueCents: phase.budgetCents,
        approvedHoursTenths: approved.reduce((sum, e) => sum + e.hoursTenths, 0),
        approvedCostCents: costCents(approved),
        recentCostCents: costCents(recent),
        pendingCostCents: costCents(pending),
        teamRatesCents: phase.team.map((m) => m.rateCents),
      };
    });
    return {
      id: project.id,
      code: project.code,
      name: project.name,
      client: project.client,
      targetMarginBp: project.targetMarginBp,
      pms: project.managers
        .map((m) => ({ memberId: m.memberId, name: m.member.user.name }))
        .sort((a, b) => a.name.localeCompare(b.name, "pt")),
      phases: project.phases.map((ph) => ({ id: ph.id, name: ph.name, createdAt: ph.createdAt })),
      figures: projectFigures(phases, {
        marginBp: project.targetMarginBp,
        paceWorkdays,
        thresholds,
      }),
    };
  });

  return {
    reference,
    pace: { ...pace, workdays: paceWorkdays },
    projects: summaries,
    company: companyFigures(summaries.map((s) => s.figures)),
  };
}
