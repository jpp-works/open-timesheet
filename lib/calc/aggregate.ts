import { availableBudgetCents, budgetConsumption, currentMargin } from "./budget";
import { daysToExhaust, remainingHours, type DaysToExhaust } from "./forecast";
import { dailyRateCents, teamAverageRateCents } from "./rates";
import {
  DEFAULT_THRESHOLDS,
  trafficLight,
  type TrafficLight,
  type TrafficLightThresholds,
} from "./traffic-light";

// Aggregation rules (docs/SPECIFICATION.md, "Financial calculations"):
// - real values, with sign: a negative B enters the sums;
// - the project's C, V and B add up every phase, including closed ones;
// - project H = sum of the H of the active phases, each with its own c̄;
// - project D = B of the active phases ÷ r of the active phases.

export type PhaseInput = {
  status: "active" | "closed";
  valueCents: number;
  approvedHoursTenths: number;
  approvedCostCents: number;
  /** Approved cost in the 4 full weeks before the current one. */
  recentCostCents: number;
  /** Cost of hours submitted and still pending approval (a scenario, kept apart). */
  pendingCostCents: number;
  teamRatesCents: readonly number[];
};

export type CalcContext = {
  marginBp: number;
  /** Working days in the 4 weeks of the pace (normally 20). */
  paceWorkdays: number;
  thresholds?: TrafficLightThresholds;
};

export type PhaseFigures = {
  status: PhaseInput["status"];
  valueCents: number;
  costCents: number;
  pendingCostCents: number;
  availableCents: number;
  margin: number | null;
  consumption: number | null;
  light: TrafficLight;
  averageRateCents: number | null;
  /** Only in active phases; a closed phase no longer accepts hours. */
  remainingHours: number | null;
  dailyRateCents: number | null;
  daysToExhaust: DaysToExhaust | null;
};

/**
 * The traffic-light colour. With nothing to spend (€0 value) there is no usage to show, but once
 * there is cost the budget has already been exceeded: red.
 */
function lightOf(consumption: number | null, costCents: number, ctx: CalcContext) {
  if (consumption === null && costCents > 0) return "red" as const;
  return trafficLight(consumption, ctx.thresholds ?? DEFAULT_THRESHOLDS);
}

export function phaseFigures(phase: PhaseInput, ctx: CalcContext): PhaseFigures {
  const active = phase.status === "active";
  const available = availableBudgetCents(phase.valueCents, ctx.marginBp, phase.approvedCostCents);
  const consumption = budgetConsumption(phase.valueCents, ctx.marginBp, phase.approvedCostCents);
  const averageRate = teamAverageRateCents(phase);
  const rate = dailyRateCents(phase.recentCostCents, ctx.paceWorkdays);
  return {
    status: phase.status,
    valueCents: phase.valueCents,
    costCents: phase.approvedCostCents,
    pendingCostCents: phase.pendingCostCents,
    availableCents: available,
    margin: currentMargin(phase.valueCents, phase.approvedCostCents),
    consumption,
    light: lightOf(consumption, phase.approvedCostCents, ctx),
    averageRateCents: averageRate,
    remainingHours: active ? remainingHours(available, averageRate) : null,
    dailyRateCents: active ? rate : null,
    daysToExhaust: active ? daysToExhaust(available, rate) : null,
  };
}

export type ProjectFigures = Omit<PhaseFigures, "status"> & {
  marginBp: number;
  phases: PhaseFigures[];
};

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export function projectFigures(phases: readonly PhaseInput[], ctx: CalcContext): ProjectFigures {
  const figures = phases.map((phase) => phaseFigures(phase, ctx));
  const active = figures.filter((f) => f.status === "active");

  const valueCents = sum(figures.map((f) => f.valueCents));
  const costCents = sum(figures.map((f) => f.costCents));
  const availableCents = sum(figures.map((f) => f.availableCents));
  const consumption = budgetConsumption(valueCents, ctx.marginBp, costCents);

  const hours = active.map((f) => f.remainingHours).filter((h): h is number => h !== null);
  const rates = active.map((f) => f.dailyRateCents).filter((r): r is number => r !== null);
  const dailyRate = rates.length > 0 ? sum(rates) : null;
  const approvedHoursTenths = sum(phases.map((p) => p.approvedHoursTenths));

  return {
    marginBp: ctx.marginBp,
    phases: figures,
    valueCents,
    costCents,
    pendingCostCents: sum(figures.map((f) => f.pendingCostCents)),
    availableCents,
    margin: currentMargin(valueCents, costCents),
    consumption,
    light: lightOf(consumption, costCents, ctx),
    // Project c̄, for display only ("average team cost"): weighted by all hours.
    averageRateCents: approvedHoursTenths > 0 ? (costCents * 10) / approvedHoursTenths : null,
    remainingHours: hours.length > 0 ? sum(hours) : null,
    dailyRateCents: dailyRate,
    daysToExhaust:
      active.length > 0 ? daysToExhaust(sum(active.map((f) => f.availableCents)), dailyRate) : null,
  };
}

export type CompanyFigures = {
  projectCount: number;
  valueCents: number;
  costCents: number;
  pendingCostCents: number;
  availableCents: number;
  /** Average target margin weighted by value, in basis points. */
  averageTargetMarginBp: number | null;
  lights: Record<TrafficLight, number>;
};

/** Overview: sum of the active projects passed to it. */
export function companyFigures(projects: readonly ProjectFigures[]): CompanyFigures {
  const valueCents = sum(projects.map((p) => p.valueCents));
  const lights: Record<TrafficLight, number> = { green: 0, amber: 0, red: 0 };
  for (const project of projects) lights[project.light]++;
  return {
    projectCount: projects.length,
    valueCents,
    costCents: sum(projects.map((p) => p.costCents)),
    pendingCostCents: sum(projects.map((p) => p.pendingCostCents)),
    availableCents: sum(projects.map((p) => p.availableCents)),
    averageTargetMarginBp:
      valueCents > 0 ? sum(projects.map((p) => p.marginBp * p.valueCents)) / valueCents : null,
    lights,
  };
}
