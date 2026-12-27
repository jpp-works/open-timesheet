"use client";

import { useLocale, useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Link, useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { PROJECT_ORDERS, type ProjectOrder } from "@/lib/calc";
import { formatEuros } from "@/lib/format/money";
import type { DashboardRow } from "@/server/data/dashboard";
import { ConsumptionBar, DaysLeft, LightLabel, RemainingHours } from "./figures";

// Project table in the overview (Dashboard.dc.html), with "Ordenar por" (sort by; Phase 7
// decisions). The order lives in the address, with the view and the PM.

const figure = "px-3 py-3 text-right font-mono text-sm font-medium whitespace-nowrap tabular-nums";

export function ProjectsTable({
  rows,
  order,
  query,
  actions,
}: {
  rows: DashboardRow[];
  order: ProjectOrder;
  /** Current view and PM, to keep when the order changes. */
  query: Record<string, string>;
  actions?: React.ReactNode;
}) {
  const t = useTranslations("Dashboard");
  const locale = useLocale() as AppLocale;
  const router = useRouter();
  const euros = (cents: number) => formatEuros(cents, locale);

  return (
    <section
      aria-labelledby="projects-title"
      className="rounded-lg border bg-card"
      data-tour="traffic-light"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-5 max-md:px-4">
        <h2 id="projects-title" className="text-lg font-semibold">
          {t("projects")}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <span id="order-label" className="text-sm text-muted-foreground">
            {t("orderLabel")}
          </span>
          <Select
            value={order}
            onValueChange={(ordem) =>
              router.push(
                {
                  pathname: "/dashboard",
                  query: { ...query, ...(ordem !== "critical" && { ordem }) },
                },
                { scroll: false },
              )
            }
          >
            <SelectTrigger aria-labelledby="order-label" className="h-9 min-w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PROJECT_ORDERS.map((value) => (
                <SelectItem key={value} value={value}>
                  {t(`orders.${value}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {actions}
        </div>
      </div>
      <div className="relative overflow-x-auto">
        <table data-stack className="w-full min-w-[980px] border-collapse text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="min-w-52 border-b pr-3 pb-2.5 pl-6 text-left font-medium">
                {t("columns.project")}
              </th>
              <th scope="col" className="border-b px-3 pb-2.5 text-left font-medium">
                {t("columns.pm")}
              </th>
              <th scope="col" className="border-b px-3 pb-2.5 text-right font-medium">
                {t("columns.value")}
              </th>
              <th scope="col" className="border-b px-3 pb-2.5 text-right font-medium">
                {t("columns.cost")}
              </th>
              <th scope="col" className="w-[170px] border-b px-3 pb-2.5 text-left font-medium">
                {t("columns.consumption")}
              </th>
              <th scope="col" className="border-b px-3 pb-2.5 text-right font-medium">
                {t("columns.hours")}
              </th>
              <th scope="col" className="border-b px-3 pb-2.5 text-right font-medium">
                {t("columns.days")}
              </th>
              <th scope="col" className="border-b pr-6 pb-2.5 pl-3 text-left font-medium">
                {t("columns.status")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const f = row.figures;
              return (
                <tr key={row.id} className="border-b last:border-b-0 hover:bg-status-tint">
                  <th scope="row" className="py-3 pr-3 pl-6 text-left font-normal">
                    <Link
                      href={{
                        pathname: "/dashboard/projetos/[projeto]",
                        params: { projeto: row.id },
                      }}
                      className="rounded-sm font-medium outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/30"
                    >
                      {row.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {row.code} · {row.client}
                    </div>
                  </th>
                  <td
                    data-label={t("columns.pm")}
                    className="px-3 py-3 whitespace-nowrap text-muted-foreground"
                    title={row.pmNames.join(", ")}
                  >
                    {/* Several PMs: the first one and "+N", so the table fits (6 Nov 2026
                        trial). */}
                    <span aria-hidden>
                      {row.pmNames[0]}
                      {row.pmNames.length > 1 && ` +${row.pmNames.length - 1}`}
                    </span>
                    <span className="sr-only">{row.pmNames.join(", ")}</span>
                  </td>
                  <td data-label={t("columns.value")} className={figure}>
                    {euros(f.valueCents)}
                  </td>
                  <td data-label={t("columns.cost")} className={figure}>
                    {euros(f.costCents)}
                    {f.pendingCostCents > 0 && (
                      <div className="font-sans text-xs font-normal whitespace-nowrap text-muted-foreground">
                        {t("pendingShort", { value: euros(f.pendingCostCents) })}
                      </div>
                    )}
                  </td>
                  <td data-label={t("columns.consumption")} className="min-w-40 px-3 py-3">
                    <ConsumptionBar consumption={f.consumption} light={f.light} index={index} />
                  </td>
                  <td data-label={t("columns.hours")} className={figure}>
                    <RemainingHours hours={f.remainingHours} />
                  </td>
                  <td data-label={t("columns.days")} className={figure}>
                    <DaysLeft days={f.daysToExhaust} />
                  </td>
                  <td data-label={t("columns.status")} className="py-3 pr-6 pl-3">
                    <LightLabel light={f.light} id={row.id} className="whitespace-normal" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && (
        <p className="border-t px-6 py-10 text-center text-muted-foreground max-md:px-4">
          {t("empty")}
        </p>
      )}
    </section>
  );
}
