import type { AppLocale } from "@/i18n/routing";
import { intlLocale } from "./locale";

/**
 * Budget usage in %, with one decimal ("100,4"), without the unit (it comes from the translations).
 * Rounds to the tenth like the traffic light (`trafficLight`), so the number and the colour always
 * say the same (decided on 13 Nov 2026: no rounding that hides spending).
 */
export function formatPercent(fraction: number, locale: AppLocale): string {
  return new Intl.NumberFormat(intlLocale[locale], {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    useGrouping: "always",
  }).format(Math.round(fraction * 1000) / 10);
}
