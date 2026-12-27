// Cost: hours (tenths) × hourly cost (cents). One hour at €37.55/h × 0.5 h gives half a cent, so
// everything is added up and only the total is rounded.

export type CostLine = { hoursTenths: number; rateCents: number };

/** C = Σ hᵢ · cᵢ, in cents (rounded at the end). */
export function costCents(lines: readonly CostLine[]): number {
  const raw = lines.reduce((sum, line) => sum + line.hoursTenths * line.rateCents, 0);
  return Math.round(raw / 10);
}

/** Total hours, in tenths. */
export function totalHoursTenths(lines: readonly { hoursTenths: number }[]): number {
  return lines.reduce((sum, line) => sum + line.hoursTenths, 0);
}
