import { isWeekend, weekDays, type CalendarDay, type IsoDate } from "@/lib/dates";

// Weekly grid rules (docs/SPECIFICATION.md, "Hour recording rules" and "Decisions", Phase 4). Hours
// in tenths (75 = 7.5 h), always multiples of 5.

/**
 * Working time with an effective date: the company's, or the person's (part-time). On a person,
 * null = goes back to following the company's working time from that date.
 */
export type Schedule = { weeklyHoursTenths: number | null; effectiveFrom: IsoDate };

/** The company settings that affect the grid. */
export type TimesheetSettings = {
  weekendEntryAllowed: boolean;
  weekendCountsAsOvertime: boolean;
  overtimeAllowed: boolean;
  maxDailyHoursTenths: number;
};

const latestOn = (schedules: readonly Schedule[], date: IsoDate) =>
  schedules
    .filter((s) => s.effectiveFrom <= date)
    .reduce<Schedule | null>(
      (best, s) => (!best || s.effectiveFrom > best.effectiveFrom ? s : best),
      null,
    );

/**
 * A person's weekly hours on a day: their own working time in force (part-time) or, without one,
 * the company's. Changing the working time does not alter previous weeks.
 */
export function weeklyHoursOn(
  date: IsoDate,
  company: readonly Schedule[],
  member: readonly Schedule[] = [],
): number {
  const own = ownWeeklyOn(date, member);
  if (own !== null) return own;
  const schedule = latestOn(company, date);
  if (!schedule || schedule.weeklyHoursTenths === null) {
    throw new Error(`No working time in force on ${date}.`);
  }
  return schedule.weeklyHoursTenths;
}

/** The person's own working time on a day, or null if they follow the company's. */
export function ownWeeklyOn(date: IsoDate, member: readonly Schedule[]): number | null {
  return latestOn(member, date)?.weeklyHoursTenths ?? null;
}

/**
 * The next change of the person's weekly hours after `today` (own or company working time), or
 * null. So that the user list shows what is already scheduled.
 */
export function nextWeeklyChange(
  today: IsoDate,
  company: readonly Schedule[],
  member: readonly Schedule[] = [],
): { weeklyTenths: number; from: IsoDate } | null {
  const now = weeklyHoursOn(today, company, member);
  const dates = [...new Set([...company, ...member].map((s) => s.effectiveFrom))]
    .filter((date) => date > today)
    .sort();
  for (const date of dates) {
    const weeklyTenths = weeklyHoursOn(date, company, member);
    if (weeklyTenths !== now) return { weeklyTenths, from: date };
  }
  return null;
}

/** Hours in a working day: the weekly ones ÷ 5 (what public holidays and vacation fill in). */
export const dailyHoursTenths = (weeklyTenths: number) => Math.round(weeklyTenths / 5);

/** Why a day does not accept project hours. */
export type DayBlock = "weekend" | "holiday" | "vacation" | "vacationPending";

export type GridDay = {
  date: IsoDate;
  /** null: accepts hours. */
  block: DayBlock | null;
  /** Public holiday or company day (name or translation key). */
  holiday?: CalendarDay;
  /** Hours expected on that day (0 at weekends). */
  expectedTenths: number;
  /**
   * Hours that fill themselves in and count towards the total (public holiday, approved vacation).
   */
  autoTenths: number;
  /** Maximum the person can record on that day (0 if blocked). */
  maxTenths: number;
};

export type VacationDay = { date: IsoDate; status: "APPROVED" | "SUBMITTED" };

/** The 7 days of a week, with what blocks each one and the expected hours. */
export function gridDays({
  monday,
  weeklyTenths,
  settings,
  calendar,
  vacations,
}: {
  monday: IsoDate;
  weeklyTenths: number;
  settings: TimesheetSettings;
  /** Public holidays and company days (may include other years). */
  calendar: readonly CalendarDay[];
  /** The person's vacation days (approved or pending). */
  vacations: readonly VacationDay[];
}): GridDay[] {
  const daily = dailyHoursTenths(weeklyTenths);
  const holidays = new Map(calendar.map((day) => [day.date, day]));
  const vacation = new Map(vacations.map((v) => [v.date, v.status]));

  return weekDays(monday).map((date) => {
    if (isWeekend(date)) {
      const max = !settings.weekendEntryAllowed
        ? 0
        : settings.weekendCountsAsOvertime && !settings.overtimeAllowed
          ? 0
          : settings.maxDailyHoursTenths;
      return {
        date,
        block: settings.weekendEntryAllowed ? null : "weekend",
        expectedTenths: 0,
        autoTenths: 0,
        maxTenths: max,
      };
    }
    const holiday = holidays.get(date);
    if (holiday) {
      return {
        date,
        block: "holiday",
        holiday,
        expectedTenths: daily,
        autoTenths: daily,
        maxTenths: 0,
      };
    }
    const status = vacation.get(date);
    if (status) {
      const approved = status === "APPROVED";
      return {
        date,
        block: approved ? "vacation" : "vacationPending",
        expectedTenths: daily,
        // Pending blocks the day, but only counts once approved.
        autoTenths: approved ? daily : 0,
        maxTenths: 0,
      };
    }
    return {
      date,
      block: null,
      expectedTenths: daily,
      autoTenths: 0,
      maxTenths: settings.overtimeAllowed ? settings.maxDailyHoursTenths : daily,
    };
  });
}

/** Overtime for a day: the excess over the expected hours; at weekends, if it counts. */
export function overtimeTenths(
  day: Pick<GridDay, "date" | "expectedTenths">,
  totalTenths: number,
  settings: Pick<TimesheetSettings, "weekendCountsAsOvertime">,
): number {
  if (isWeekend(day.date)) return settings.weekendCountsAsOvertime ? totalTenths : 0;
  return Math.max(0, totalTenths - day.expectedTenths);
}

export type ParsedHours =
  { ok: true; tenths: number } | { ok: false; error: "format" | "step" | "range" };

/**
 * What is typed in a cell: empty = 0; "7,5" or "7.5"; multiples of 0.5 h up to 24 h. Weekly hours
 * use the same notation with another maximum.
 */
export function parseHours(input: string, maxHours = 24): ParsedHours {
  const text = input.trim().replace(",", ".");
  if (text === "") return { ok: true, tenths: 0 };
  if (!/^\d+(\.\d+)?$/.test(text)) return { ok: false, error: "format" };
  const hours = Number(text);
  if (hours > maxHours) return { ok: false, error: "range" };
  const tenths = Math.round(hours * 10);
  if (Math.abs(hours * 10 - tenths) > 1e-9 || tenths % 5 !== 0) {
    return { ok: false, error: "step" };
  }
  return { ok: true, tenths };
}

export type WeekCheck = {
  /** Recorded + filled in automatically (public holidays, approved vacation). */
  totalTenths: number;
  /** The person's hours for that week. */
  expectedTenths: number;
  /** What is missing (0 if complete). */
  missingTenths: number;
  /** Days above the maximum (in order). */
  overLimitDays: IsoDate[];
  canSubmit: boolean;
};

/**
 * It can be submitted when the total reaches the person's hours and no day goes over the maximum.
 * Each day does not have to be complete.
 */
export function checkWeek(
  days: readonly GridDay[],
  enteredTenthsByDay: ReadonlyMap<IsoDate, number>,
  weeklyTenths: number,
): WeekCheck {
  let total = 0;
  const overLimitDays: IsoDate[] = [];
  for (const day of days) {
    const entered = enteredTenthsByDay.get(day.date) ?? 0;
    total += entered + day.autoTenths;
    if (entered > day.maxTenths) overLimitDays.push(day.date);
  }
  const missing = Math.max(0, weeklyTenths - total);
  return {
    totalTenths: total,
    expectedTenths: weeklyTenths,
    missingTenths: missing,
    overLimitDays,
    canSubmit: missing === 0 && overLimitDays.length === 0,
  };
}
