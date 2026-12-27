import { describe, expect, it } from "vitest";
import { generateWeeks, workdaysOf } from "./history";
import { PACE_WEEKS, PHASES, type PhaseKey } from "./plan";

const weeks = generateWeeks();
const rateOf = (phase: PhaseKey, who: string) =>
  PHASES.find((p) => p.key === phase)!.team[who as keyof (typeof PHASES)[number]["team"]]!;

function costByPhase(filter: (week: (typeof weeks)[number]) => boolean) {
  const cost = new Map<PhaseKey, number>();
  for (const week of weeks.filter(filter)) {
    for (const line of week.lines) {
      if (!("phase" in line.target)) continue;
      const hours = Object.values(line.days).reduce((a, b) => a + b, 0);
      const phase = line.target.phase;
      cost.set(phase, (cost.get(phase) ?? 0) + hours * rateOf(phase, week.who));
    }
  }
  return cost;
}

const approved = (w: (typeof weeks)[number]) => w.status === "APPROVED";

describe("sample company history", () => {
  it("approved cost per phase equal to the plan (C)", () => {
    const cost = costByPhase(approved);
    expect(Object.fromEntries(cost)).toEqual({
      "freixo.study": 5_904,
      "freixo.execution": 13_532,
      "freixo.site": 1_964,
      "boavista.licensing": 19_800,
      "breiner.execution": 13_420,
      "breiner.site": 4_480,
      "maia.execution": 6_100,
      "muro.design": 9_297,
      "gaia.design": 2_300,
      "leca.supervision": 9_396,
      "valongo.study": 7_907,
    });
    expect([...cost.values()].reduce((a, b) => a + b, 0)).toBe(94_100);
  });

  it("Freixo's pace: 405 €/day in W45 to W48 (20 working days)", () => {
    const recent = costByPhase(
      (w) => approved(w) && (PACE_WEEKS as readonly number[]).includes(w.week),
    );
    const freixo = (recent.get("freixo.execution") ?? 0) + (recent.get("freixo.site") ?? 0);
    expect(recent.get("freixo.execution")).toBe(6_600);
    expect(Math.abs(freixo / 20 - 405)).toBeLessThan(0.2);
  });

  it("every approved week is complete: 8 h per working day", () => {
    for (const week of weeks.filter(approved)) {
      const total = week.lines.reduce(
        (sum, line) => sum + Object.values(line.days).reduce((a, b) => a + b, 0),
        0,
      );
      expect(total, `${week.who} S${week.week}`).toBe(workdaysOf(week.who, week.week).length * 8);
    }
  });

  it("no day goes over 8 h or falls on a public holiday or vacation", () => {
    for (const week of weeks.filter(approved)) {
      const workdays = new Set(workdaysOf(week.who, week.week));
      const perDay = new Map<string, number>();
      for (const line of week.lines) {
        for (const [day, hours] of Object.entries(line.days)) {
          expect(workdays.has(day), `${week.who} ${day}`).toBe(true);
          perDay.set(day, (perDay.get(day) ?? 0) + hours);
        }
      }
      for (const hours of perDay.values()) expect(hours).toBeLessThanOrEqual(8);
    }
  });

  it("Ana's W48 is the same as Main.dc.html", () => {
    const ana48 = weeks.find((w) => w.who === "ana" && w.week === 48)!;
    expect(ana48.status).toBe("APPROVED");
    const byPhase = Object.fromEntries(
      ana48.lines.map((l) => [
        "phase" in l.target ? l.target.phase : "internal",
        Object.values(l.days),
      ]),
    );
    expect(byPhase).toEqual({
      "freixo.execution": [3, 4, 5, 4, 2],
      "boavista.licensing": [4, 3, 3, 4, 5],
      "breiner.site": [1, 1, 1],
    });
  });

  it("pending: Marta W48, Ana, João and Pedro W49, all with 40 h (with public holiday and vacation)", () => {
    const pending = weeks.filter((w) => w.status === "SUBMITTED");
    expect(pending.map((w) => `${w.who} S${w.week}`).sort()).toEqual([
      "ana S49",
      "joao S49",
      "marta S48",
      "pedro S49",
    ]);
    for (const week of pending) {
      const hours = week.lines.reduce(
        (sum, l) => sum + Object.values(l.days).reduce((a, b) => a + b, 0),
        0,
      );
      expect(hours + (5 - workdaysOf(week.who, week.week).length) * 8, `${week.who}`).toBe(40);
    }
    expect(weeks.some((w) => w.who === "marta" && w.week === 48 && approved(w))).toBe(false);
  });
});
