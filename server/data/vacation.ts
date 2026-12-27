import "server-only";
import { vacationBalance, type VacationBalance } from "@/lib/calc";
import { isoDate, yearOf, type CalendarDay, type IsoDate } from "@/lib/dates";
import { blockedCalendar, loadCalendar } from "./calendar";
import type { ScopedDb } from "./scoped";
import { baseOfYear } from "./vacation-balance";

// Yearly vacation calendar (Main.dc.html): the person's vacation (approved and pending), their
// colleagues' to detect overlaps, the public holidays and the year's balance.

const VACATION = "VACATION";
const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);
const day = (date: IsoDate) => new Date(`${date}T00:00:00Z`);

export type VacationYear = {
  year: number;
  balance: VacationBalance;
  approved: IsoDate[];
  pending: IsoDate[];
  /** Pending requests, with their days (the whole request is withdrawn). */
  pendingRequests: { id: string; dates: IsoDate[] }[];
  /** Approved days with a pending unlock request. */
  unlockRequested: IsoDate[];
  /** The year's public holidays and company days. */
  holidays: CalendarDay[];
  /**
   * Colleagues on vacation (approved or pending) on each day; vacation only, never other absences.
   */
  colleagues: Record<IsoDate, string[]>;
};

export async function loadVacationYear(
  db: ScopedDb,
  memberId: string,
  year: number,
): Promise<VacationYear> {
  const range = { gte: day(isoDate(year, 1, 1)), lte: day(isoDate(year, 12, 31)) };
  const vacation = {
    date: range,
    status: { in: ["APPROVED", "SUBMITTED"] as ("APPROVED" | "SUBMITTED")[] },
    absenceType: { systemKey: VACATION },
  };
  const [member, latest, calendar, own, others, unlocks] = await Promise.all([
    db.member.findUniqueOrThrow({ where: { id: memberId }, select: { vacationBaseDays: true } }),
    // The year's record or, without one, the most recent earlier one.
    db.vacationBalance.findFirst({
      where: { memberId, year: { lte: year } },
      orderBy: { year: "desc" },
      select: { year: true, baseDays: true, carriedOverDays: true },
    }),
    loadCalendar(db),
    db.absence.findMany({
      where: { memberId, ...vacation },
      select: { date: true, status: true, requestId: true },
    }),
    db.absence.findMany({
      where: { memberId: { not: memberId }, member: { status: "ACTIVE" }, ...vacation },
      select: { date: true, member: { select: { user: { select: { name: true } } } } },
      orderBy: { date: "asc" },
    }),
    db.vacationUnlockRequest.findMany({
      where: { memberId, status: "SUBMITTED" },
      select: { dates: true },
    }),
  ]);

  const approved = own.filter((a) => a.status === "APPROVED").map((a) => toIso(a.date));
  const pending = own.filter((a) => a.status === "SUBMITTED").map((a) => toIso(a.date));
  const byRequest = new Map<string, IsoDate[]>();
  for (const a of own.filter((a) => a.status === "SUBMITTED" && a.requestId)) {
    byRequest.set(a.requestId!, [...(byRequest.get(a.requestId!) ?? []), toIso(a.date)]);
  }
  const inYear = (date: IsoDate) => yearOf(date) === year;
  const unlockRequested = [
    ...new Set(unlocks.flatMap((u) => u.dates.map(toIso)).filter(inYear)),
  ].sort();
  const colleagues: Record<IsoDate, string[]> = {};
  for (const absence of others) {
    const names = (colleagues[toIso(absence.date)] ??= []);
    if (!names.includes(absence.member.user.name)) {
      names.push(absence.member.user.name);
      names.sort((a, b) => a.localeCompare(b));
    }
  }

  return {
    year,
    balance: vacationBalance({
      ...baseOfYear(latest ? [latest] : [], year, member.vacationBaseDays),
      approvedDays: approved.length,
      pendingDays: pending.length,
    }),
    approved: approved.sort(),
    pending: pending.sort(),
    pendingRequests: [...byRequest].map(([id, dates]) => ({ id, dates: dates.sort() })),
    unlockRequested,
    holidays: blockedCalendar(calendar, [year]),
    colleagues,
  };
}
