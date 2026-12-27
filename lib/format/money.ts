import type { AppLocale } from "@/i18n/routing";
import { intlLocale } from "./locale";

// Money stored in cents (integers). Shown without decimals when the value is round (12 450 €) and
// with two when it has cents (37,55 €). useGrouping "always": by default pt-PT does not separate
// thousands in 4-digit numbers (5904 €).
export function formatMoney(cents: number, locale: AppLocale): string {
  const fractionDigits = cents % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat(intlLocale[locale], {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
    useGrouping: "always",
  }).format(cents / 100);
}

/** Dashboard totals: rounded to the euro, with the typographic minus sign (−1 400 €). */
export function formatEuros(cents: number, locale: AppLocale): string {
  return formatMoney(Math.round(cents / 100) * 100, locale).replace("-", "−");
}

/** Chart axis: "10 mil €" / "€10K". */
export function formatCompactEuros(cents: number, locale: AppLocale): string {
  return new Intl.NumberFormat(intlLocale[locale], {
    style: "currency",
    currency: "EUR",
    notation: "compact",
    // Without the explicit minimum, Node 22 (production) inherits the euro's 2 decimals: "40,0 mil
    // €".
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(cents / 100);
}

/**
 * Value for a euro field: "28" without cents, "15,50" with cents (always two decimals, like the
 * rest of the money; it used to show "15,5"). No thousands separator.
 */
export function moneyInput(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace(".", ",");
}
