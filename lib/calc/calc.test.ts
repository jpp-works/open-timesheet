import { describe, expect, it } from "vitest";
import {
  availableBudgetCents,
  budgetConsumption,
  companyFigures,
  costCents,
  currentMargin,
  dailyRateCents,
  daysToExhaust,
  phaseFigures,
  projectFigures,
  remainingHours,
  teamAverageRateCents,
  trafficLight,
  type CalcContext,
  type PhaseInput,
  type ProjectFigures,
} from ".";

const eur = (euros: number) => Math.round(euros * 100);
const hours = (h: number) => Math.round(h * 10);
const PACE_WORKDAYS = 20; // W45 to W48 of 2026

describe("base functions", () => {
  it("C = Σ h · c, rounded only in the total", () => {
    expect(costCents([{ hoursTenths: hours(7.5), rateCents: eur(38) }])).toBe(eur(285));
    // 0.5 h × €37.55 = €18.775; twice = €37.55 (without losing the half cent)
    const half = { hoursTenths: hours(0.5), rateCents: 3755 };
    expect(costCents([half, half])).toBe(3755);
  });

  it("Freixo's B, M and usage (example from docs/ARCHITECTURE.md)", () => {
    const V = eur(48_000);
    const C = eur(21_400);
    expect(availableBudgetCents(V, 2500, C)).toBe(eur(14_600));
    expect(Math.round(budgetConsumption(V, 2500, C)! * 100)).toBe(59);
    expect(currentMargin(V, C)).toBeCloseTo(0.554, 3);
  });

  it("B can be negative and usage can go over 100 %", () => {
    expect(availableBudgetCents(eur(22_000), 2500, eur(17_900))).toBe(eur(-1_400));
    expect(Math.round(budgetConsumption(eur(22_000), 2500, eur(17_900))! * 100)).toBe(108);
  });

  it("c̄ weighted by hours; simple average while there are no hours", () => {
    const team = [eur(38), eur(45), eur(22), eur(20)];
    // 10 h at €38 + 30 h at €22 → €1,040 / 40 h = €26/h
    expect(
      teamAverageRateCents({
        approvedHoursTenths: hours(40),
        approvedCostCents: eur(1_040),
        teamRatesCents: team,
      }),
    ).toBe(eur(26));
    expect(
      teamAverageRateCents({ approvedHoursTenths: 0, approvedCostCents: 0, teamRatesCents: team }),
    ).toBe(eur(31.25));
    expect(
      teamAverageRateCents({ approvedHoursTenths: 0, approvedCostCents: 0, teamRatesCents: [] }),
    ).toBeNull();
  });

  it("r and D: working days, 'no pace' and 'used up'", () => {
    expect(dailyRateCents(eur(8_100), PACE_WORKDAYS)).toBe(eur(405));
    expect(dailyRateCents(0, PACE_WORKDAYS)).toBeNull();
    expect(daysToExhaust(eur(14_600), eur(405))).toEqual({ kind: "days", days: 14_600 / 405 });
    expect(daysToExhaust(eur(14_600), null)).toEqual({ kind: "noPace" });
    expect(daysToExhaust(eur(-1_400), eur(480))).toEqual({ kind: "exhausted" });
    expect(remainingHours(eur(-1_400), eur(33))).toBeCloseTo(-42.4, 1);
  });

  it("traffic light: green < 75 %, amber 75–100 %, red > 100 %", () => {
    expect(trafficLight(0.749)).toBe("green");
    expect(trafficLight(0.75)).toBe("amber");
    expect(trafficLight(1)).toBe("amber");
    expect(trafficLight(1.001)).toBe("red");
    expect(trafficLight(0.7, { amberPct: 60, redPct: 90 })).toBe("amber");
  });

  it("traffic light to one decimal, as shown: the colour always matches the percentage (bug 16)", () => {
    // 74.96% is shown as "75,0 %" and 100.04% as "100,0 %": both amber.
    expect(trafficLight(0.7496)).toBe("amber");
    expect(trafficLight(1.0004)).toBe("amber");
    // 74.94% is shown as "74,9 %" (green) and 100.06% as "100,1 %" (red).
    expect(trafficLight(0.7494)).toBe("green");
    expect(trafficLight(1.0006)).toBe("red");
  });
});

// Ponte pedonal do Freixo, with the exact hours per person and phase from DashboardProjeto.dc.html.
const RATES = { ana: eur(38), pedro: eur(45), joao: eur(22), marta: eur(20) };
const line = (h: number, rate: number) => ({ hoursTenths: hours(h), rateCents: rate });

function phaseFrom(
  status: PhaseInput["status"],
  value: number,
  lines: { hoursTenths: number; rateCents: number }[],
  recentPerDay: number,
  team: number[],
): PhaseInput {
  return {
    status,
    valueCents: eur(value),
    approvedHoursTenths: lines.reduce((s, l) => s + l.hoursTenths, 0),
    approvedCostCents: costCents(lines),
    recentCostCents: eur(recentPerDay * PACE_WORKDAYS),
    pendingCostCents: 0,
    teamRatesCents: team,
  };
}

const freixoPhases: PhaseInput[] = [
  phaseFrom(
    "closed",
    8_000,
    [line(62, RATES.ana), line(40, RATES.pedro), line(54, RATES.joao), line(28, RATES.marta)],
    0,
    Object.values(RATES),
  ),
  phaseFrom(
    "active",
    32_000,
    [line(150, RATES.ana), line(36, RATES.pedro), line(156, RATES.joao), line(139, RATES.marta)],
    330,
    Object.values(RATES),
  ),
  phaseFrom("active", 8_000, [line(28, RATES.ana), line(20, RATES.pedro)], 75, [
    RATES.ana,
    RATES.pedro,
    RATES.joao,
  ]),
];

const ctx25: CalcContext = { marginBp: 2500, paceWorkdays: PACE_WORKDAYS };

describe("Ponte pedonal do Freixo", () => {
  const project = projectFigures(freixoPhases, ctx25);
  const [study, execution, site] = project.phases;

  it("cost per phase equal to the prototype", () => {
    expect(study!.costCents).toBe(eur(5_904));
    expect(execution!.costCents).toBe(eur(13_532));
    expect(site!.costCents).toBe(eur(1_964));
    expect(project.costCents).toBe(eur(21_400));
  });

  it("the project's B adds up every phase, including the closed one", () => {
    expect(study!.availableCents).toBe(eur(96));
    expect(execution!.availableCents).toBe(eur(10_468));
    expect(site!.availableCents).toBe(eur(4_036));
    expect(project.availableCents).toBe(eur(14_600));
    expect(Math.round(project.consumption! * 100)).toBe(59);
    expect(project.light).toBe("green");
  });

  it("H per phase with each phase's c̄; the closed one does not count", () => {
    expect(study!.remainingHours).toBeNull();
    expect(execution!.averageRateCents! / 100).toBeCloseTo(28.13, 2);
    expect(Math.round(execution!.remainingHours!)).toBe(372);
    expect(site!.averageRateCents! / 100).toBeCloseTo(40.92, 2);
    expect(Math.round(site!.remainingHours!)).toBe(99);
    expect(Math.round(project.remainingHours!)).toBe(471);
  });

  it("the project's D = B of the active phases ÷ r of the active phases", () => {
    expect(project.dailyRateCents).toBe(eur(405));
    expect(project.daysToExhaust).toEqual({ kind: "days", days: 14_504 / 405 });
    expect(Math.round(14_504 / 405)).toBe(36);
  });

  it("the project's c̄ ≈ 30 €/h (average team cost in the KPI)", () => {
    expect(Math.round(project.averageRateCents! / 100)).toBe(30);
  });

  it("a phase without hours uses the team's simple average", () => {
    const fresh = phaseFigures(
      { ...freixoPhases[2]!, approvedHoursTenths: 0, approvedCostCents: 0, recentCostCents: 0 },
      ctx25,
    );
    expect(fresh.averageRateCents).toBe(eur(35));
    expect(fresh.daysToExhaust).toEqual({ kind: "noPace" });
  });
});

describe("phase with a value of 0 € (bug 15)", () => {
  it("with cost it turns red, without a percentage; without cost it is green", () => {
    const zero = (cost: number) =>
      phaseFigures({ ...freixoPhases[2]!, valueCents: 0, approvedCostCents: eur(cost) }, ctx25);
    expect(zero(500)).toMatchObject({ consumption: null, light: "red" });
    expect(zero(0)).toMatchObject({ consumption: null, light: "green" });
    const project = projectFigures(
      [{ ...freixoPhases[2]!, valueCents: 0, approvedCostCents: eur(500) }],
      ctx25,
    );
    expect(project).toMatchObject({ consumption: null, light: "red" });
  });
});

// The other projects, from C, c̄ and r (with Muro at €40/h and Leça at €36/h).
function simplePhase(value: number, cost: number, cbar: number, r: number): PhaseInput {
  return {
    status: "active",
    valueCents: eur(value),
    approvedHoursTenths: (eur(cost) * 10) / eur(cbar),
    approvedCostCents: eur(cost),
    recentCostCents: eur(r * PACE_WORKDAYS),
    pendingCostCents: 0,
    teamRatesCents: [eur(cbar)],
  };
}

const projects: { name: string; marginBp: number; phases: PhaseInput[] }[] = [
  { name: "Freixo", marginBp: 2500, phases: freixoPhases },
  { name: "Boavista", marginBp: 3000, phases: [simplePhase(36_500, 19_800, 29, 540)] },
  {
    name: "Breiner",
    marginBp: 2500,
    // C and r split 75% / 25% between Projeto de execução and Assistência em obra.
    phases: [simplePhase(18_000, 13_425, 33, 360), simplePhase(4_000, 4_475, 33, 120)],
  },
  { name: "Maia", marginBp: 2000, phases: [simplePhase(18_200, 6_100, 27, 260)] },
  { name: "Muro", marginBp: 2500, phases: [simplePhase(12_800, 9_300, 40, 310)] },
  { name: "Gaia", marginBp: 3000, phases: [simplePhase(6_500, 2_300, 26, 120)] },
  { name: "Leça", marginBp: 2000, phases: [simplePhase(15_000, 9_400, 36, 230)] },
  { name: "Valongo", marginBp: 2500, phases: [simplePhase(9_400, 7_900, 30, 150)] },
];

const days = (d: ProjectFigures["daysToExhaust"]) =>
  d?.kind === "days" ? Math.round(d.days) : d?.kind;

describe("Phase 1 acceptance table (3 Dec 2026)", () => {
  const figures = projects.map((p) =>
    projectFigures(p.phases, { marginBp: p.marginBp, paceWorkdays: PACE_WORKDAYS }),
  );

  it.each([
    ["Freixo", 59, 14_600, 471, 36, "green"],
    ["Boavista", 77, 5_750, 198, 11, "amber"],
    ["Breiner", 108, -1_400, -42, "exhausted", "red"],
    ["Maia", 42, 8_460, 313, 33, "green"],
    ["Muro", 97, 300, 8, 1, "amber"],
    ["Gaia", 51, 2_250, 87, 19, "green"],
    ["Leça", 78, 2_600, 72, 11, "amber"],
    ["Valongo", 112, -850, -28, "exhausted", "red"],
  ] as const)("%s", (name, pct, available, h, d, light) => {
    const f = figures[projects.findIndex((p) => p.name === name)]!;
    expect(Math.round(f.consumption! * 100)).toBe(pct);
    expect(f.availableCents).toBe(eur(available));
    expect(Math.round(f.remainingHours!)).toBe(h);
    expect(days(f.daysToExhaust)).toBe(d);
    expect(f.light).toBe(light);
  });

  it("company: proposals, cost, available budget with its sign, margin and traffic light", () => {
    const company = companyFigures(figures);
    expect(company.projectCount).toBe(8);
    expect(company.valueCents).toBe(eur(168_400));
    expect(company.costCents).toBe(eur(94_100));
    expect(company.availableCents).toBe(eur(31_710));
    expect(Math.round(company.averageTargetMarginBp! / 100)).toBe(25);
    expect(company.lights).toEqual({ green: 3, amber: 3, red: 2 });
  });
});
