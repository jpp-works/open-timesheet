export type TrafficLight = "green" | "amber" | "red";

/** Traffic-light limits in %, set by the admin (75 and 100 by default). */
export type TrafficLightThresholds = { amberPct: number; redPct: number };

export const DEFAULT_THRESHOLDS: TrafficLightThresholds = { amberPct: 75, redPct: 100 };

/**
 * By budget usage: green below 75%, amber from 75% to 100%, red above 100% (the target margin is no
 * longer met).
 */
export function trafficLight(
  consumption: number | null,
  thresholds: TrafficLightThresholds = DEFAULT_THRESHOLDS,
): TrafficLight {
  if (consumption === null) return "green";
  // To a tenth of a percentage point, as displayed (formatPercent): "100,0 %" is amber and "100,1
  // %" red, so the number and the colour never contradict each other.
  const pct = Math.round(consumption * 1000) / 10;
  if (pct < thresholds.amberPct) return "green";
  if (pct <= thresholds.redPct) return "amber";
  return "red";
}
