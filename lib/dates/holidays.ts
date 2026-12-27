import { addDays, isoDate, yearOf, type IsoDate } from "./day";
import { easterSunday } from "./easter";

// The names of the national holidays are in the translations (Holidays.<key>); only the key is
// here.
export type NationalHolidayKey =
  | "newYear"
  | "goodFriday"
  | "easter"
  | "freedom"
  | "labour"
  | "corpusChristi"
  | "portugal"
  | "assumption"
  | "republic"
  | "allSaints"
  | "independence"
  | "immaculateConception"
  | "christmas";

export type CalendarDayType = "national" | "municipal" | "company";

export type CalendarDay = {
  date: IsoDate;
  type: CalendarDayType;
  /** Translation key (national holidays) or name typed by the company. */
  key?: NationalHolidayKey;
  name?: string;
};

// Suspended from 2013 to 2015 (Law 23/2012), restored in 2016.
const SUSPENDED_2013_2015: NationalHolidayKey[] = [
  "corpusChristi",
  "republic",
  "allSaints",
  "independence",
];

/** Portugal's 13 mandatory national holidays in a year. */
export function nationalHolidays(year: number): CalendarDay[] {
  const easter = easterSunday(year);
  const all: [IsoDate, NationalHolidayKey][] = [
    [isoDate(year, 1, 1), "newYear"],
    [addDays(easter, -2), "goodFriday"],
    [easter, "easter"],
    [isoDate(year, 4, 25), "freedom"],
    [isoDate(year, 5, 1), "labour"],
    [addDays(easter, 60), "corpusChristi"],
    [isoDate(year, 6, 10), "portugal"],
    [isoDate(year, 8, 15), "assumption"],
    [isoDate(year, 10, 5), "republic"],
    [isoDate(year, 11, 1), "allSaints"],
    [isoDate(year, 12, 1), "independence"],
    [isoDate(year, 12, 8), "immaculateConception"],
    [isoDate(year, 12, 25), "christmas"],
  ];
  return all
    .filter(([, key]) => !(year >= 2013 && year <= 2015 && SUSPENDED_2013_2015.includes(key)))
    .map(([date, key]) => ({ date, type: "national" as const, key }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export type CompanyCalendar = {
  /**
   * Municipal holidays: they repeat every year on the same day. A removed holiday still applies
   * before `until` (the day it was removed), so past weeks do not change.
   */
  municipal: readonly { month: number; day: number; name: string; until?: IsoDate }[];
  /** Company days: they only apply on the given date. */
  companyDays: readonly { date: IsoDate; name: string }[];
};

/** Every blocked day of a year: national, municipal and company. */
export function calendarDays(year: number, calendar: CompanyCalendar): CalendarDay[] {
  const municipal = calendar.municipal.flatMap((m) => {
    const date = isoDate(year, m.month, m.day);
    return m.until && date >= m.until ? [] : [{ date, type: "municipal" as const, name: m.name }];
  });
  const company = calendar.companyDays
    .filter((c) => yearOf(c.date) === year)
    .map((c) => ({ date: c.date, type: "company" as const, name: c.name }));
  return [...nationalHolidays(year), ...municipal, ...company].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}
