import { isWorkday, type IsoDate } from "@/lib/dates";

// Vacation balance (docs/SPECIFICATION.md, "Vacation"): base days + carried over from the previous
// year − approved (including future ones) − pending. Counted in working days.

export type VacationBalance = {
  baseDays: number;
  carriedOverDays: number;
  approvedDays: number;
  pendingDays: number;
  /** What can still be requested (can be negative if the admin lowers the days). */
  availableDays: number;
};

export function vacationBalance(input: Omit<VacationBalance, "availableDays">): VacationBalance {
  return {
    ...input,
    availableDays: input.baseDays + input.carriedOverDays - input.approvedDays - input.pendingDays,
  };
}

/** The maximum days carried over per person (same as in the user panel). */
export const MAX_CARRIED_OVER_DAYS = 60;

/**
 * Year close: the suggested value to carry over is what is left of the year, never below 0 or above
 * the maximum. In the person's first year in the app 0 is suggested: vacation taken before using it
 * is not recorded, and the admin types the real value.
 */
export function suggestedCarryOver(leftoverDays: number, firstYear: boolean) {
  if (firstYear) return 0;
  return Math.min(MAX_CARRIED_OVER_DAYS, Math.max(0, leftoverDays));
}

/**
 * The days that count in a request: working days only (no weekends, public holidays or company
 * days).
 */
export function vacationWorkdays(dates: readonly IsoDate[], blocked: ReadonlySet<IsoDate>) {
  return [...new Set(dates)].filter((date) => isWorkday(date, blocked)).sort();
}

export type VacationRequestCheck =
  | { ok: true; days: IsoDate[] }
  | { ok: false; error: "empty" | "past" | "taken" | "exceedsBalance"; days: IsoDate[] };

/**
 * A vacation request: working days from today on, still free, within the balance. Non-working days
 * that were selected do not count (and are not shown as selectable).
 */
export function checkVacationRequest({
  dates,
  today,
  blocked,
  taken,
  availableDays,
}: {
  dates: readonly IsoDate[];
  today: IsoDate;
  blocked: ReadonlySet<IsoDate>;
  /** Days already approved or pending. */
  taken: ReadonlySet<IsoDate>;
  availableDays: number;
}): VacationRequestCheck {
  const days = vacationWorkdays(dates, blocked);
  if (days.length === 0) return { ok: false, error: "empty", days };
  if (days.some((d) => d < today)) return { ok: false, error: "past", days };
  if (days.some((d) => taken.has(d))) return { ok: false, error: "taken", days };
  if (days.length > availableDays) return { ok: false, error: "exceedsBalance", days };
  return { ok: true, days };
}
