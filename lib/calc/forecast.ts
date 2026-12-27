// Forecasts from the available budget B.

/** H = B ÷ c̄, in hours (can be negative). Without c̄ there is no forecast. */
export function remainingHours(availableCents: number, rateCents: number | null): number | null {
  return rateCents && rateCents > 0 ? availableCents / rateCents : null;
}

export type DaysToExhaust =
  | { kind: "days"; days: number }
  /** Budget already used up (B ≤ 0). */
  | { kind: "exhausted" }
  /** No approved hours in the last 4 weeks. */
  | { kind: "noPace" };

/** D = B ÷ r, in working days. */
export function daysToExhaust(availableCents: number, dailyRate: number | null): DaysToExhaust {
  if (availableCents <= 0) return { kind: "exhausted" };
  if (!dailyRate || dailyRate <= 0) return { kind: "noPace" };
  return { kind: "days", days: availableCents / dailyRate };
}
