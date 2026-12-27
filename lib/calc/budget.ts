// V = value (phase budget), m = target margin in basis points (2500 = 25%), C = approved cost. All
// in cents.

const BP = 10_000;

/** V · (1 − m): the part of the value that can be spent while keeping the target margin. */
export function spendableCents(valueCents: number, marginBp: number): number {
  return Math.round((valueCents * (BP - marginBp)) / BP);
}

/** B = V · (1 − m) − C. Can be negative (over budget). */
export function availableBudgetCents(valueCents: number, marginBp: number, costCents: number) {
  return spendableCents(valueCents, marginBp) - costCents;
}

/** M = (V − C) / V, as a fraction. Without a value there is no margin. */
export function currentMargin(valueCents: number, costCents: number): number | null {
  return valueCents > 0 ? (valueCents - costCents) / valueCents : null;
}

/** Budget usage = C ÷ (V · (1 − m)), as a fraction (0.59 = 59%). */
export function budgetConsumption(
  valueCents: number,
  marginBp: number,
  costCents: number,
): number | null {
  const spendable = spendableCents(valueCents, marginBp);
  return spendable > 0 ? costCents / spendable : null;
}
