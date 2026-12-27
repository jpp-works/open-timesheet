import { addDays, diffDays, isoDate, isoWeekday, yearOf, type IsoDate } from "./day";

export type IsoWeek = { year: number; week: number };

/** Monday of the week that contains the day. */
export function mondayOf(date: IsoDate): IsoDate {
  return addDays(date, 1 - isoWeekday(date));
}

/** ISO 8601 week: starts on Monday; week 1 is the one with the year's first Thursday. */
export function isoWeek(date: IsoDate): IsoWeek {
  const thursday = addDays(date, 4 - isoWeekday(date));
  const year = yearOf(thursday);
  const firstThursday = addDays(isoDate(year, 1, 4), 4 - isoWeekday(isoDate(year, 1, 4)));
  return { year, week: 1 + diffDays(firstThursday, thursday) / 7 };
}

/** Monday of an ISO week. */
export function isoWeekStart(year: number, week: number): IsoDate {
  return addDays(mondayOf(isoDate(year, 1, 4)), (week - 1) * 7);
}

/** The 7 days (Monday to Sunday) of the week starting on `monday`. */
export function weekDays(monday: IsoDate): IsoDate[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/**
 * The `count` full ISO weeks before the week of `reference` (used in the pace r). E.g. on 3 Dec
 * 2026 (W49), 4 weeks = 2 Nov to 29 Nov (W45 to W48).
 */
export function previousCompleteWeeks(
  reference: IsoDate,
  count: number,
): { from: IsoDate; to: IsoDate } {
  const currentMonday = mondayOf(reference);
  return { from: addDays(currentMonday, -7 * count), to: addDays(currentMonday, -1) };
}

/** A week's address parameter: "2026-W49". */
export function weekParam(monday: IsoDate): string {
  const { year, week } = isoWeek(monday);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** Monday of the week in a "2026-W49" parameter; null if not valid. */
export function parseWeekParam(value: string | null | undefined): IsoDate | null {
  const match = /^(\d{4})-W(\d{2})$/.exec(value ?? "");
  if (!match) return null;
  const [year, week] = [Number(match[1]), Number(match[2])];
  if (week < 1 || week > 53) return null;
  const monday = isoWeekStart(year, week);
  // Week 53 only exists in some years.
  return isoWeek(monday).year === year ? monday : null;
}
