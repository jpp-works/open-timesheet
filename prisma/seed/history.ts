import {
  calendarDays,
  eachDay,
  isoWeekStart,
  isWorkday,
  weekDays,
  type IsoDate,
} from "@/lib/dates";
import { COMPANY, VACATIONS, type PersonKey } from "./example-company";
import {
  ANA_WEEK_48,
  FIRST_WEEK,
  LAST_APPROVED_WEEK,
  PACE_WEEKS,
  PENDING_WEEKS,
  PHASES,
  type DayHours,
  type PhaseKey,
} from "./plan";

// Generates, without a database, the sample company's weeks of hours from the plan. All in whole
// half hours ("units") so rounding errors never build up.

const YEAR = 2026;
const UNITS_PER_DAY = 16; // 8 h per working day in half hours
const LAST_EARLY_WEEK = PACE_WEEKS[0] - 1;

/** Who records hours in the history (Inês has not joined yet; Tiago is inactive). */
export const WORKERS: PersonKey[] = ["ana", "joao", "marta", "pedro", "sofia", "rui", "carlos"];

export type LineTarget = { phase: PhaseKey } | { internal: "nonBillable" };

export type GeneratedLine = { target: LineTarget; days: Record<IsoDate, number> };

export type GeneratedWeek = {
  who: PersonKey;
  week: number;
  monday: IsoDate;
  status: "APPROVED" | "SUBMITTED";
  /** For pending ones, the date in the prototypes; for approved ones, Friday at 17:00. */
  submittedAt: string;
  lines: GeneratedLine[];
};

const blocked = new Set(calendarDays(YEAR, COMPANY.calendar).map((d) => d.date));

/** Each person's approved vacation days. */
const vacationDays = (() => {
  const map = new Map<PersonKey, Set<IsoDate>>();
  for (const v of VACATIONS.filter((v) => v.status === "APPROVED")) {
    const days = map.get(v.who) ?? new Set<IsoDate>();
    for (const day of eachDay(v.from, v.to)) if (isWorkday(day, blocked)) days.add(day);
    map.set(v.who, days);
  }
  return map;
})();

export function vacationDaysOf(who: PersonKey): ReadonlySet<IsoDate> {
  return vacationDays.get(who) ?? new Set();
}

/** Days the person works in that week: working days, without public holidays or vacation. */
export function workdaysOf(who: PersonKey, week: number): IsoDate[] {
  const off = vacationDaysOf(who);
  return weekDays(isoWeekStart(YEAR, week))
    .slice(0, 5)
    .filter((day) => isWorkday(day, blocked) && !off.has(day));
}

/** Spreads `units` over the weeks, in proportion to the weights, without losing any unit. */
function spread(units: number, weeks: number[], weight: (week: number) => number) {
  const weights = weeks.map(weight);
  const total = weights.reduce((a, b) => a + b, 0);
  const result = new Map<number, number>();
  if (units === 0) return result;
  if (total === 0) throw new Error("There are no working days to spread the hours over.");
  let cumulative = 0;
  let given = 0;
  weeks.forEach((week, i) => {
    cumulative += weights[i]!;
    const upTo = Math.round((units * cumulative) / total);
    result.set(week, upTo - given);
    given = upTo;
  });
  return result;
}

const toUnits = (hours: number) => {
  const units = hours * 2;
  if (!Number.isInteger(units)) throw new Error(`${hours} h is not a multiple of 0.5 h.`);
  return units;
};

/** Units per person → week → phase, for the approved weeks. */
function plannedUnits() {
  const plan = new Map<PersonKey, Map<number, Map<PhaseKey, number>>>();
  const add = (who: PersonKey, week: number, phase: PhaseKey, units: number) => {
    if (units === 0) return;
    const byWeek = plan.get(who) ?? new Map<number, Map<PhaseKey, number>>();
    const byPhase = byWeek.get(week) ?? new Map<PhaseKey, number>();
    byPhase.set(phase, (byPhase.get(phase) ?? 0) + units);
    byWeek.set(week, byPhase);
    plan.set(who, byWeek);
  };

  for (const phase of PHASES) {
    const [start, end] = phase.weeks;
    for (const [who, allocation] of Object.entries(phase.hours) as [
      PersonKey,
      (typeof phase.hours)[PersonKey],
    ][]) {
      if (!allocation) continue;
      const recentUnits = allocation.recent.map(toUnits);
      const earlyUnits = toUnits(allocation.total) - recentUnits.reduce((a, b) => a + b, 0);
      if (earlyUnits < 0) throw new Error(`${phase.key}/${who}: recent hours above the total.`);
      PACE_WEEKS.forEach((week, i) => add(who, week, phase.key, recentUnits[i]!));
      const earlyWeeks: number[] = [];
      for (let w = start; w <= Math.min(end, LAST_EARLY_WEEK); w++) earlyWeeks.push(w);
      const spreadUnits = spread(earlyUnits, earlyWeeks, (w) => workdaysOf(who, w).length);
      for (const [week, units] of spreadUnits) add(who, week, phase.key, units);
    }
  }
  return plan;
}

/** Fills the days of the week in order, 8 h per day, line by line. */
function fillDays(
  days: IsoDate[],
  lines: { target: LineTarget; units: number }[],
): GeneratedLine[] {
  const free = days.map(() => UNITS_PER_DAY);
  let day = 0;
  return lines.map(({ target, units }) => {
    const result: GeneratedLine = { target, days: {} };
    let left = units;
    while (left > 0) {
      if (day >= days.length) throw new Error("Week without enough free days.");
      const take = Math.min(left, free[day]!);
      if (take > 0) {
        result.days[days[day]!] = (result.days[days[day]!] ?? 0) + take / 2;
        free[day]! -= take;
        left -= take;
      }
      if (free[day] === 0) day++;
    }
    return result;
  });
}

const fixedDays = (monday: IsoDate, hours: DayHours): Record<IsoDate, number> => {
  const result: Record<IsoDate, number> = {};
  weekDays(monday)
    .slice(0, 5)
    .forEach((day, i) => {
      if (hours[i]! > 0) result[day] = hours[i]!;
    });
  return result;
};

/** Every week: approved ones (W10 to W48) and the pending ones from the prototypes. */
export function generateWeeks(): GeneratedWeek[] {
  const plan = plannedUnits();
  const pendingKeys = new Set(PENDING_WEEKS.map((p) => `${p.who}:${p.week}`));
  const weeks: GeneratedWeek[] = [];

  for (const who of WORKERS) {
    for (let week = FIRST_WEEK; week <= LAST_APPROVED_WEEK; week++) {
      if (pendingKeys.has(`${who}:${week}`)) continue;
      const monday = isoWeekStart(YEAR, week);
      const days = workdaysOf(who, week);
      const capacity = days.length * UNITS_PER_DAY;
      const byPhase = plan.get(who)?.get(week) ?? new Map<PhaseKey, number>();
      const projectUnits = [...byPhase.values()].reduce((a, b) => a + b, 0);
      if (projectUnits > capacity) {
        throw new Error(
          `${who} W${week}: ${projectUnits / 2} h on projects for ${capacity / 2} h available.`,
        );
      }

      let lines: GeneratedLine[];
      if (who === "ana" && week === 48) {
        lines = Object.entries(ANA_WEEK_48).map(([phase, hours]) => ({
          target: { phase: phase as PhaseKey },
          days: fixedDays(monday, hours!),
        }));
        const fixedUnits = lines.reduce(
          (sum, l) => sum + Object.values(l.days).reduce((a, b) => a + b * 2, 0),
          0,
        );
        if (fixedUnits !== projectUnits) throw new Error("Ana W48 does not match the plan.");
      } else {
        const items = [...byPhase].map(([phase, units]) => ({
          target: { phase } as LineTarget,
          units,
        }));
        if (capacity > projectUnits) {
          items.push({ target: { internal: "nonBillable" }, units: capacity - projectUnits });
        }
        lines = fillDays(days, items);
      }

      weeks.push({
        who,
        week,
        monday,
        status: "APPROVED",
        submittedAt: `${weekDays(monday)[4]}T17:00:00Z`,
        lines,
      });
    }
  }

  for (const pending of PENDING_WEEKS) {
    const monday = isoWeekStart(YEAR, pending.week);
    weeks.push({
      who: pending.who,
      week: pending.week,
      monday,
      status: "SUBMITTED",
      submittedAt: pending.submittedAt,
      lines: Object.entries(pending.lines).map(([phase, hours]) => ({
        target: { phase: phase as PhaseKey },
        days: fixedDays(monday, hours!),
      })),
    });
  }

  return weeks;
}
