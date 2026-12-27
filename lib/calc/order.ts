import type { ProjectFigures } from "./aggregate";
import type { DaysToExhaust } from "./forecast";
import type { TrafficLight } from "./traffic-light";

// Sorting of the dashboard's project table (Phase 7 decisions).

export const PROJECT_ORDERS = ["critical", "days", "consumption", "value", "pm", "name"] as const;
export type ProjectOrder = (typeof PROJECT_ORDERS)[number];

export type OrderableProject = {
  code: string;
  name: string;
  pmNames: readonly string[];
  figures: Pick<ProjectFigures, "light" | "consumption" | "daysToExhaust" | "valueCents">;
};

const LIGHT_RANK: Record<TrafficLight, number> = { red: 0, amber: 1, green: 2 };

/** Used-up budgets first, then days from fewest to most; "sem ritmo" (no pace) at the end. */
function daysRank(days: DaysToExhaust | null): number {
  if (!days) return Number.POSITIVE_INFINITY;
  if (days.kind === "exhausted") return Number.NEGATIVE_INFINITY;
  if (days.kind === "noPace") return Number.MAX_VALUE;
  return days.days;
}

const consumptionOf = (p: OrderableProject) => p.figures.consumption ?? -1;
const byText = (a: string, b: string) => a.localeCompare(b, "pt", { sensitivity: "base" });

const COMPARE: Record<ProjectOrder, (a: OrderableProject, b: OrderableProject) => number> = {
  // Most critical first: reds, ambers, greens; within a colour, whichever runs out first and, on a
  // tie, the highest usage.
  critical: (a, b) =>
    LIGHT_RANK[a.figures.light] - LIGHT_RANK[b.figures.light] ||
    daysRank(a.figures.daysToExhaust) - daysRank(b.figures.daysToExhaust) ||
    consumptionOf(b) - consumptionOf(a),
  days: (a, b) =>
    daysRank(a.figures.daysToExhaust) - daysRank(b.figures.daysToExhaust) ||
    consumptionOf(b) - consumptionOf(a),
  consumption: (a, b) => consumptionOf(b) - consumptionOf(a),
  value: (a, b) => b.figures.valueCents - a.figures.valueCents,
  pm: (a, b) => byText(a.pmNames.join(", "), b.pmNames.join(", ")),
  name: (a, b) => byText(a.name, b.name),
};

export function isProjectOrder(value: unknown): value is ProjectOrder {
  return PROJECT_ORDERS.includes(value as ProjectOrder);
}

/** A sorted copy; the code breaks ties, so the order is always the same. */
export function sortProjects<T extends OrderableProject>(
  projects: readonly T[],
  order: ProjectOrder,
) {
  return [...projects].sort((a, b) => COMPARE[order](a, b) || a.code.localeCompare(b.code));
}
