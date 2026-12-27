import "server-only";
import type { ScopedDb } from "./scoped";

// Base and carried-over days of a year. Before, a year without a record used the person's current
// base days: changing the days today changed the balance of past years.

type Tx = Parameters<Parameters<ScopedDb["$transaction"]>[0]>[0];
type Row = { year: number; baseDays: number; carriedOverDays: number };

/**
 * With a record for the year, its own. Without one, the base days come from the most recent earlier
 * record and there are no carried-over days; only with no earlier record at all are the person's
 * current days used. `rows`: the person's records (any year, any order).
 */
export function baseOfYear(rows: readonly Row[], year: number, currentBaseDays: number) {
  const own = rows.find((r) => r.year === year);
  if (own) return { baseDays: own.baseDays, carriedOverDays: own.carriedOverDays };
  const earlier = rows.filter((r) => r.year < year).sort((a, b) => b.year - a.year)[0];
  return { baseDays: earlier?.baseDays ?? currentBaseDays, carriedOverDays: 0 };
}

/** The same, read from the database for one person. */
export async function loadBaseOfYear(
  db: ScopedDb | Tx,
  memberId: string,
  year: number,
  currentBaseDays: number,
) {
  const latest = await db.vacationBalance.findFirst({
    where: { memberId, year: { lte: year } },
    orderBy: { year: "desc" },
    select: { year: true, baseDays: true, carriedOverDays: true },
  });
  return baseOfYear(latest ? [latest] : [], year, currentBaseDays);
}
