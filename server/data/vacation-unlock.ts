import "server-only";
import { mondayOf, type IsoDate } from "@/lib/dates";
import { AlreadyDecided } from "./already-decided";
import type { ScopedDb } from "./scoped";

// Vacation with the same flow as hours: withdrawing a pending request and unlocking approved days.
// Vacation days are not deleted: they become CANCELLED and stop counting in the balance, the
// calendar and the grid.

type Tx = Parameters<Parameters<ScopedDb["$transaction"]>[0]>[0];

const VACATION = "VACATION";
const day = (date: IsoDate) => new Date(`${date}T00:00:00Z`);
const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);

/**
 * Lock on the person: the requests, unlocks and decisions about their vacation go one at a time,
 * and each one checks again, after the lock, what the previous one saved.
 */
export async function lockMember(tx: Tx, memberId: string) {
  await tx.member.update({ where: { id: memberId }, data: { updatedAt: new Date() } });
}

/** The days in `dates` that already have a pending vacation unlock request. */
export async function pendingUnlockDays(
  db: ScopedDb | Tx,
  memberId: string,
  dates: IsoDate[],
): Promise<IsoDate[]> {
  const pending = await db.vacationUnlockRequest.findMany({
    where: { memberId, status: "SUBMITTED", dates: { hasSome: dates.map(day) } },
    select: { dates: true },
  });
  const wanted = new Set(dates);
  return [...new Set(pending.flatMap((p) => p.dates.map(toIso)))].filter((d) => wanted.has(d));
}

/** How many of the days in `dates` are the person's approved vacation. */
export async function countApprovedVacation(db: ScopedDb | Tx, memberId: string, dates: IsoDate[]) {
  return db.absence.count({
    where: {
      memberId,
      date: { in: dates.map(day) },
      status: "APPROVED",
      absenceType: { systemKey: VACATION },
    },
  });
}

/**
 * Days that stop being vacation in an already submitted week: they open on every line so the person
 * can record hours, like those of a rejected line, and close on submitting again. Applies to past
 * and future days (a week can be submitted before it ends).
 */
export async function reopenIfSubmitted(tx: Tx, memberId: string, dates: IsoDate[]) {
  const byWeek = new Map<IsoDate, IsoDate[]>();
  for (const date of dates) {
    const monday = mondayOf(date);
    byWeek.set(monday, [...(byWeek.get(monday) ?? []), date]);
  }
  const weeks = await tx.timesheetWeek.findMany({
    where: { memberId, weekStart: { in: [...byWeek.keys()].map(day) }, submittedAt: { not: null } },
    select: { id: true, weekStart: true },
  });
  for (const week of weeks) {
    await tx.timesheetWeek.update({
      where: { id: week.id },
      data: { reopenedDates: { push: byWeek.get(toIso(week.weekStart))!.map(day) } },
    });
  }
}

/**
 * Approved unlock: the approved vacation days become CANCELLED (they return to the balance) and
 * those in a submitted week open. If any is no longer approved, another decision got there first:
 * undoes everything.
 */
export async function releaseVacationDays(tx: Tx, memberId: string, dates: IsoDate[]) {
  const { count } = await tx.absence.updateMany({
    where: {
      memberId,
      date: { in: dates.map(day) },
      status: "APPROVED",
      absenceType: { systemKey: VACATION },
    },
    data: { status: "CANCELLED" },
  });
  if (count !== dates.length) throw new AlreadyDecided();
  await reopenIfSubmitted(tx, memberId, dates);
}
