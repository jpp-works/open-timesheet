import { eachDay, isWeekend, type IsoDate } from "./day";

/** Working day: neither a weekend nor one of the blocked days (public holidays, company days). */
export function isWorkday(date: IsoDate, blocked: ReadonlySet<IsoDate>): boolean {
  return !isWeekend(date) && !blocked.has(date);
}

/** Working days from `from` to `to`, inclusive. */
export function workdaysBetween(
  from: IsoDate,
  to: IsoDate,
  blocked: ReadonlySet<IsoDate>,
): IsoDate[] {
  return eachDay(from, to).filter((date) => isWorkday(date, blocked));
}
