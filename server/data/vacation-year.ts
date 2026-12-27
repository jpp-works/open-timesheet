import "server-only";
import { suggestedCarryOver, vacationBalance } from "@/lib/calc";
import { yearOf, type IsoDate } from "@/lib/dates";
import type { ScopedDb } from "./scoped";
import { baseOfYear } from "./vacation-balance";

// Vacation year close: in Management › Users the admin carries over the days left from the previous
// year to the current one. Previous year only, from 1 January (in December vacation for that year
// can still be booked).

const VACATION = "VACATION";
export const CARRY_OVER_ACTION = "vacation.carriedOver";

export type CarryOverRow = {
  memberId: string;
  name: string;
  /** Base and carried-over days of the closing year. */
  baseDays: number;
  carriedOverDays: number;
  /** Approved and pending vacation in that year. */
  approvedDays: number;
  pendingDays: number;
  /** What is left (can be negative if the admin lowered the days after approval). */
  leftoverDays: number;
  /** No record of previous years: vacation from before the app is not recorded. */
  firstYear: boolean;
  /** The value to suggest in the field. */
  suggested: number;
  /** Already carried over: the saved value (null: not yet). */
  saved: number | null;
  /** What was left at the time of carrying over (to warn if it changed meanwhile). */
  leftoverAtClose: number | null;
};

export type CarryOverView = {
  /** The closing year (the one before today's). */
  year: number;
  /** Already carried over for at least one person. */
  carried: boolean;
  rows: CarryOverRow[];
};

/**
 * The people who were in the company the previous year (they have a record for that year or were
 * created by 31 Dec), without deactivated or anonymised ones (people who leave the company do not
 * take days into the next year; if reactivated, they appear again). null: nobody.
 */
export async function loadCarryOver(db: ScopedDb, today: IsoDate): Promise<CarryOverView | null> {
  const year = yearOf(today) - 1;
  const next = year + 1;
  const [members, balances, absences, logs] = await Promise.all([
    db.member.findMany({
      where: { status: { notIn: ["INACTIVE", "ANONYMIZED"] } },
      select: {
        id: true,
        vacationBaseDays: true,
        createdAt: true,
        user: { select: { name: true } },
      },
    }),
    db.vacationBalance.findMany({
      where: { year: { lte: next } },
      select: {
        memberId: true,
        year: true,
        baseDays: true,
        carriedOverDays: true,
        carriedAt: true,
      },
    }),
    db.absence.groupBy({
      by: ["memberId", "status"],
      where: {
        date: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) },
        status: { in: ["APPROVED", "SUBMITTED"] },
        absenceType: { systemKey: VACATION },
      },
      _count: true,
    }),
    db.auditLog.findMany({
      where: { entityType: "Member", action: CARRY_OVER_ACTION },
      orderBy: { at: "desc" },
      select: { entityId: true, after: true },
    }),
  ]);

  // What was left at this year's last close, per person.
  const leftoverAtClose = new Map<string, number>();
  for (const log of logs) {
    const after = log.after as { year?: unknown; leftoverDays?: unknown } | null;
    if (after?.year !== next || typeof after.leftoverDays !== "number") continue;
    if (!leftoverAtClose.has(log.entityId)) leftoverAtClose.set(log.entityId, after.leftoverDays);
  }
  const endOfYear = new Date(`${next}-01-01T00:00:00Z`);
  const count = (memberId: string, status: string) =>
    absences.find((a) => a.memberId === memberId && a.status === status)?._count ?? 0;

  const rows: CarryOverRow[] = [];
  for (const member of members) {
    const own = balances.filter((b) => b.memberId === member.id);
    const inYear = own.some((b) => b.year === year) || member.createdAt < endOfYear;
    if (!inYear) continue;
    const firstYear = !own.some((b) => b.year < year);
    const balance = vacationBalance({
      ...baseOfYear(own, year, member.vacationBaseDays),
      approvedDays: count(member.id, "APPROVED"),
      pendingDays: count(member.id, "SUBMITTED"),
    });
    const target = own.find((b) => b.year === next);
    const saved = target?.carriedAt ? target.carriedOverDays : null;
    rows.push({
      memberId: member.id,
      name: member.user.name,
      baseDays: balance.baseDays,
      carriedOverDays: balance.carriedOverDays,
      approvedDays: balance.approvedDays,
      pendingDays: balance.pendingDays,
      leftoverDays: balance.availableDays,
      firstYear,
      suggested: suggestedCarryOver(balance.availableDays, firstYear),
      saved,
      leftoverAtClose: saved === null ? null : (leftoverAtClose.get(member.id) ?? null),
    });
  }
  if (rows.length === 0) return null;
  rows.sort((a, b) => a.name.localeCompare(b.name, "pt"));
  return { year, carried: rows.some((r) => r.saved !== null), rows };
}
