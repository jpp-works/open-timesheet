import "server-only";
import {
  calendarDays,
  isoDate,
  nationalHolidays,
  type CalendarDay,
  type CompanyCalendar,
  type IsoDate,
  type NationalHolidayKey,
} from "@/lib/dates";
import type { ScopedDb } from "./scoped";

// Company calendar: municipal holidays and company days (national ones are computed). Also the
// catalogues for Management › Calendar and absences.

const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);

/**
 * The days that block the grid. A removed (archived) day still applies on dates before its removal,
 * so past weeks do not change.
 */
export async function loadCalendar(db: ScopedDb): Promise<CompanyCalendar> {
  const days = await db.calendarDay.findMany();
  const until = (d: (typeof days)[number]) => (d.archivedAt ? toIso(d.archivedAt) : undefined);
  return {
    municipal: days
      .filter((d) => d.type === "MUNICIPAL")
      .map((d) => ({ month: d.month!, day: d.day!, name: d.name, until: until(d) })),
    companyDays: days
      .filter((d) => d.type === "COMPANY")
      .filter((d) => !d.archivedAt || toIso(d.date!) < until(d)!)
      .map((d) => ({ date: toIso(d.date!), name: d.name })),
  };
}

/** Public holidays (national and municipal) and company days of the given years. */
export function blockedCalendar(calendar: CompanyCalendar, years: number[]): CalendarDay[] {
  return [...new Set(years)].flatMap((year) => calendarDays(year, calendar));
}

/** A day in Management › Calendar and absences: national ones have no id (they are computed). */
export type CalendarRow = {
  id: string | null;
  date: IsoDate;
  type: CalendarDay["type"];
  /** National holidays: translation key (Holidays.*). */
  key?: NationalHolidayKey;
  name?: string;
};

export type CatalogItem = { id: string; name: string; system?: boolean };

export type CalendarAdmin = {
  year: number;
  days: CalendarRow[];
  absenceTypes: CatalogItem[];
  activities: CatalogItem[];
};

/** A year's public holidays and company days, absence types and internal activities. */
export async function loadCalendarAdmin(db: ScopedDb, year: number): Promise<CalendarAdmin> {
  const [days, types, activities] = await Promise.all([
    db.calendarDay.findMany({ where: { archivedAt: null } }),
    db.absenceType.findMany({ where: { archivedAt: null }, orderBy: { createdAt: "asc" } }),
    db.internalActivity.findMany({ where: { archivedAt: null }, orderBy: { createdAt: "asc" } }),
  ]);
  const rows: CalendarRow[] = [
    ...nationalHolidays(year).map((h) => ({ id: null, date: h.date, type: h.type, key: h.key })),
    ...days
      .filter((d) => d.type === "MUNICIPAL")
      .map((d) => ({
        id: d.id,
        date: isoDate(year, d.month!, d.day!),
        type: "municipal" as const,
        name: d.name,
      })),
    ...days
      .filter((d) => d.type === "COMPANY" && d.date!.getUTCFullYear() === year)
      .map((d) => ({ id: d.id, date: toIso(d.date!), type: "company" as const, name: d.name })),
  ];
  return {
    year,
    days: rows.sort((a, b) => a.date.localeCompare(b.date)),
    absenceTypes: types.map((t) => ({
      id: t.id,
      name: t.name,
      ...(t.systemKey && { system: true }),
    })),
    activities: activities.map((a) => ({ id: a.id, name: a.name })),
  };
}
