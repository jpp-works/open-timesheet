import type { AppLocale } from "@/i18n/routing";
import { intlLocale } from "./locale";

// Hours stored in tenths (75 = 7.5 h). The number is shown without the unit; the "h" comes from the
// translations, next to the value.
export function formatHours(tenths: number, locale: AppLocale): string {
  return new Intl.NumberFormat(intlLocale[locale], {
    maximumFractionDigits: 1,
    useGrouping: "always",
  }).format(tenths / 10);
}

/** Whole hours (dashboard forecasts), with the typographic minus sign: "−32". */
export function formatWholeHours(hours: number, locale: AppLocale): string {
  return new Intl.NumberFormat(intlLocale[locale], {
    maximumFractionDigits: 0,
    useGrouping: "always",
  })
    .format(Math.round(hours) || 0)
    .replace("-", "−");
}
