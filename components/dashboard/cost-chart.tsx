"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import type { AppLocale } from "@/i18n/routing";
import { formatMonthRange } from "@/lib/format/dates";
import { formatCompactEuros, formatEuros } from "@/lib/format/money";
import { cn } from "@/lib/utils";
import { BASE_SECONDS, DATA_SECONDS, EASE_OUT } from "./data-motion";
import type { WeekPoint } from "@/server/data/dashboard";

// Cumulative cost per week against the available budget (DashboardProjeto.dc.html; Phase 7
// decisions). One series (no legend; the title names it), the budget line dashed and, at the end, a
// dashed stretch with the hours pending approval. Tooltip on hover and with the arrow keys; the
// hidden table gives screen readers the same values.

const W = 1000;
const H = 270;
const LEFT = 80;
const RIGHT = 960;
const TOP = 20;
const BOTTOM = 230;

/** A "round" ceiling for the axis and the step of the grid lines (4 or 5 intervals). */
function scale(max: number) {
  const raw = Math.max(max, 1) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw)!;
  return { top: Math.ceil(max / step) * step || step, step };
}

export function CostChart({
  weeks,
  spendableCents,
  pendingCents,
  reference,
}: {
  weeks: WeekPoint[];
  spendableCents: number;
  pendingCents: number;
  reference: string;
}) {
  const t = useTranslations("Dashboard.chart");
  const locale = useLocale() as AppLocale;
  const euros = (cents: number) => formatEuros(cents, locale);
  const [active, setActive] = useState<number | null>(null);
  // DESIGN.md 9.5: the budget line appears first; the cost line draws from left to right; the
  // pending stretch and the final value come in at the end. With "reduce motion" it appears at
  // once. `animate` always stays: on the server `reduce` is null and the HTML arrives with opacity
  // 0; without `animate`, the browser never set it to 1 on a page opened directly (visual batch 1,
  // 16 Nov 2026). Same as in Reveal and GrowBar.
  const reduce = useReducedMotion();
  const appear = (delay: number) => ({
    initial: reduce ? false : { opacity: 0 },
    animate: { opacity: 1 },
    transition: reduce ? { duration: 0 } : { duration: BASE_SECONDS, ease: EASE_OUT, delay },
  });
  const drawn = BASE_SECONDS + DATA_SECONDS;

  if (weeks.length === 0) {
    return (
      <section
        aria-labelledby="chart-title"
        className="rounded-lg border bg-card px-6 py-5 max-md:px-4"
      >
        <h2 id="chart-title" className="text-lg font-semibold">
          {t("title")}
        </h2>
        <p className="py-10 text-center text-muted-foreground">{t("empty")}</p>
      </section>
    );
  }

  const n = weeks.length;
  const last = weeks[n - 1]!;
  // The pending stretch goes from the previous week to the current one (the last in the chart).
  const pendingEnd = last.cumulativeCents + pendingCents;
  const withPending = pendingCents > 0 && n > 1;
  const { top, step } = scale(Math.max(spendableCents, pendingEnd, last.cumulativeCents) * 1.05);
  const x = (i: number) => (n === 1 ? (LEFT + RIGHT) / 2 : LEFT + (i * (RIGHT - LEFT)) / (n - 1));
  const y = (cents: number) => BOTTOM - (Math.max(cents, 0) / top) * (BOTTOM - TOP);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const solid = withPending ? weeks.slice(0, -1) : weeks;
  const points = solid.map((w, i) => `${x(i).toFixed(1)},${y(w.cumulativeCents).toFixed(1)}`);
  const end = solid.length - 1;
  // With many weeks, only one in every `every` gets a label.
  const every = Math.ceil(n / 14);
  const value = (i: number) =>
    i === n - 1 && withPending ? pendingEnd : weeks[i]!.cumulativeCents;

  const move = (i: number) => setActive(Math.min(n - 1, Math.max(0, i)));
  const hovered = active === null ? null : weeks[active]!;

  return (
    <section
      aria-labelledby="chart-title"
      className="rounded-lg border bg-card px-6 pt-5 pb-4 max-md:px-4"
    >
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="chart-title" className="text-lg font-semibold">
          {t("title")}
        </h2>
        <span className="text-sm text-muted-foreground">
          {t("period", { months: formatMonthRange(weeks[0]!.monday, reference, locale) })}
        </span>
      </div>
      {/* In narrow windows the chart scrolls inside the card. On phones it opens at the end
          (the most recent weeks): right to left, only the scroll offset. */}
      <div className="overflow-x-auto max-md:[direction:rtl]">
        <div
          className="relative min-w-[640px] [direction:ltr] rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
          tabIndex={0}
          role="group"
          aria-roledescription={t("roleDescription")}
          aria-label={t("description", {
            first: euros(weeks[0]!.cumulativeCents),
            firstWeek: weeks[0]!.week,
            last: euros(last.cumulativeCents),
            lastWeek: last.week,
            budget: euros(spendableCents),
          })}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") move((active ?? -1) + 1);
            else if (e.key === "ArrowLeft") move((active ?? n) - 1);
            else if (e.key === "Home") move(0);
            else if (e.key === "End") move(n - 1);
            else if (e.key === "Escape") setActive(null);
            else return;
            e.preventDefault();
          }}
          onBlur={() => setActive(null)}
          onMouseLeave={() => setActive(null)}
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            aria-hidden
            className="block h-auto w-full overflow-visible"
            data-testid="cost-chart"
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={LEFT - 10}
                  x2={RIGHT}
                  y1={y(tick)}
                  y2={y(tick)}
                  className="stroke-border"
                />
                <text
                  x={LEFT - 20}
                  y={y(tick) + 4}
                  textAnchor="end"
                  className="fill-muted-foreground text-xs"
                >
                  {formatCompactEuros(tick, locale)}
                </text>
              </g>
            ))}

            <motion.line
              {...appear(0)}
              x1={LEFT - 10}
              x2={RIGHT}
              y1={y(spendableCents)}
              y2={y(spendableCents)}
              strokeWidth={1.5}
              strokeDasharray="6 5"
              className="stroke-muted-foreground"
            />
            <motion.text
              {...appear(0)}
              x={RIGHT}
              y={y(spendableCents) - 8}
              textAnchor="end"
              className="fill-muted-foreground text-xs font-medium"
            >
              {t("budget", { value: euros(spendableCents) })}
            </motion.text>

            {points.length > 1 && (
              <motion.polyline
                initial={reduce ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: DATA_SECONDS, ease: EASE_OUT, delay: BASE_SECONDS }}
                points={points.join(" ")}
                fill="none"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                className="stroke-primary"
              />
            )}
            {withPending && (
              <motion.g {...appear(drawn)}>
                <line
                  x1={x(end)}
                  y1={y(weeks[end]!.cumulativeCents)}
                  x2={x(n - 1)}
                  y2={y(pendingEnd)}
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  strokeLinecap="round"
                  className="stroke-primary"
                />
                <circle
                  cx={x(n - 1)}
                  cy={y(pendingEnd)}
                  r={4}
                  strokeWidth={2}
                  className="fill-card stroke-primary"
                />
              </motion.g>
            )}
            <motion.circle
              {...appear(drawn)}
              cx={x(end)}
              cy={y(weeks[end]!.cumulativeCents)}
              r={5}
              strokeWidth={2}
              className="fill-primary stroke-card"
            />
            <motion.text
              {...appear(drawn)}
              x={x(end) - (withPending ? 12 : 0)}
              y={y(weeks[end]!.cumulativeCents) - 12}
              textAnchor="end"
              className="fill-foreground font-mono text-sm font-medium"
            >
              {euros(weeks[end]!.cumulativeCents)}
            </motion.text>

            {weeks.map((w, i) =>
              i % every === 0 || i === n - 1 ? (
                <text
                  key={w.monday}
                  x={x(i)}
                  y={262}
                  textAnchor="middle"
                  className="fill-muted-foreground text-xs"
                >
                  {t("weekShort", { week: w.week })}
                </text>
              ) : null,
            )}

            {active !== null && (
              <g>
                <line x1={x(active)} x2={x(active)} y1={TOP} y2={BOTTOM} className="stroke-input" />
                <circle
                  cx={x(active)}
                  cy={y(value(active))}
                  r={5}
                  strokeWidth={2}
                  className="fill-primary stroke-card"
                />
              </g>
            )}

            {weeks.map((w, i) => {
              const half = n === 1 ? (RIGHT - LEFT) / 2 : (RIGHT - LEFT) / (n - 1) / 2;
              return (
                <rect
                  key={w.monday}
                  x={x(i) - half}
                  y={0}
                  width={half * 2}
                  height={BOTTOM + 10}
                  fill="transparent"
                  onMouseEnter={() => setActive(i)}
                />
              );
            })}
          </svg>

          {hovered && active !== null && (
            <div
              role="status"
              className={cn(
                "pointer-events-none absolute top-0 rounded-md border bg-card px-2.5 py-2 whitespace-nowrap shadow-sm",
                // Near the edges, the tooltip leans inwards instead of leaving the card.
                x(active) > W * 0.8
                  ? "-translate-x-full"
                  : x(active) < W * 0.2
                    ? ""
                    : "-translate-x-1/2",
              )}
              style={{ left: `${(x(active) / W) * 100}%` }}
            >
              <div className="text-xs text-muted-foreground">
                {t("week", { week: hovered.week })}
              </div>
              <div className="font-mono text-sm font-semibold tabular-nums">
                {euros(hovered.cumulativeCents)}
              </div>
              {active === n - 1 && withPending && (
                <div className="text-xs text-muted-foreground">
                  {t("pending", { value: euros(pendingCents) })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* A table does not shrink to 1 px: the sr-only goes on the wrapper. */}
      <div className="sr-only">
        <table>
          <caption>{t("title")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("weekColumn")}</th>
              <th scope="col">{t("valueColumn")}</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((w, i) => (
              <tr key={w.monday}>
                <th scope="row">{t("week", { week: w.week })}</th>
                <td>
                  {euros(w.cumulativeCents)}
                  {i === n - 1 &&
                    withPending &&
                    ` (${t("pending", { value: euros(pendingCents) })})`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
