"use client";

import { useLocale, useTranslations } from "next-intl";
import type { AppLocale } from "@/i18n/routing";
import type { DaysToExhaust, TrafficLight } from "@/lib/calc";
import { formatWholeHours } from "@/lib/format/hours";
import { formatPercent } from "@/lib/format/percent";
import { cn } from "@/lib/utils";
import { GrowBar, LightDot } from "./data-motion";
import { LIGHT_DOT } from "./light";

// Shared parts of the overview and the project view: traffic light, usage bar, remaining hours and
// days until the budget runs out, in the formats of Dashboard.dc.html.

export function LightLabel({
  light,
  className,
  id,
}: {
  light: TrafficLight;
  className?: string;
  /** With the project id, the dot pulses if the colour changed since the last visit. */
  id?: string;
}) {
  const t = useTranslations("Dashboard");
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)}>
      <LightDot id={id} light={light} />
      {t(`light.${light}`)}
    </span>
  );
}

/** Budget usage bar (full at 100%) with the percentage. */
export function ConsumptionBar({
  consumption,
  light,
  index = 0,
}: {
  consumption: number | null;
  light: TrafficLight;
  /** Position in the table: the bars grow 40 ms apart between rows. */
  index?: number;
}) {
  const t = useTranslations("Dashboard");
  const locale = useLocale() as AppLocale;
  const pct = consumption === null ? null : Math.round(consumption * 100);
  return (
    <div className="flex items-center gap-2.5">
      <div aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <GrowBar
          // No percentage but red (a €0 phase with cost): the bar is full.
          pct={Math.min(100, Math.max(0, pct ?? (light === "red" ? 100 : 0)))}
          index={index}
          className={cn("h-1.5 rounded-full", LIGHT_DOT[light])}
        />
      </div>
      <span className="w-16 shrink-0 text-right font-mono text-sm font-medium whitespace-nowrap tabular-nums">
        {consumption === null ? t("none") : t("pct", { value: formatPercent(consumption, locale) })}
      </span>
    </div>
  );
}

export function RemainingHours({ hours }: { hours: number | null }) {
  const t = useTranslations("Dashboard");
  const locale = useLocale() as AppLocale;
  if (hours === null) return <>{t("none")}</>;
  return <>{t("hours", { value: formatWholeHours(hours, locale) })}</>;
}

export function DaysLeft({ days }: { days: DaysToExhaust | null }) {
  const t = useTranslations("Dashboard");
  if (!days) return <>{t("none")}</>;
  if (days.kind === "exhausted") return <>{t("exhausted")}</>;
  if (days.kind === "noPace") return <>{t("noPace")}</>;
  return <>{t("days", { count: Math.round(days.days) })}</>;
}
