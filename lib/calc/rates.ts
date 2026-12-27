// c̄ = average hourly cost of the team; r = average cost per working day (pace).

/**
 * Phase c̄, in cents per hour.
 * 1. Weighted by history: approved cost ÷ approved hours (weight = each person's hours).
 * 2. Simple average of the team's hourly costs, while there are no hours. With no hours and no
 * team, there is no c̄.
 */
export function teamAverageRateCents(input: {
  approvedHoursTenths: number;
  approvedCostCents: number;
  teamRatesCents: readonly number[];
}): number | null {
  if (input.approvedHoursTenths > 0) {
    return (input.approvedCostCents * 10) / input.approvedHoursTenths;
  }
  if (input.teamRatesCents.length > 0) {
    return input.teamRatesCents.reduce((a, b) => a + b, 0) / input.teamRatesCents.length;
  }
  return null;
}

/**
 * r = approved cost in the last 4 full weeks ÷ working days in that period, in cents per day. With
 * no cost in the period, there is no pace ("sem ritmo").
 */
export function dailyRateCents(recentCostCents: number, workdays: number): number | null {
  if (recentCostCents <= 0 || workdays <= 0) return null;
  return recentCostCents / workdays;
}
