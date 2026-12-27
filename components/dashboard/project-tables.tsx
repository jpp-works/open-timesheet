"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { AppLocale } from "@/i18n/routing";
import type { PhaseFigures } from "@/lib/calc";
import { formatHours } from "@/lib/format/hours";
import { formatEuros, formatMoney } from "@/lib/format/money";
import type { MemberProfile, TeamRow } from "@/server/data/dashboard";
import { ConsumptionBar, DaysLeft, RemainingHours } from "./figures";

// Project view (DashboardProjeto.dc.html): phases, team and the team member's record in a side
// panel (Phase 7 decisions).

const figure = "px-3 py-3 text-right font-mono text-sm font-medium whitespace-nowrap tabular-nums";
const head = "border-b px-3 pb-2.5 font-medium";

export type PhaseRow = { id: string; name: string; figures: PhaseFigures };

export function PhasesTable({ phases }: { phases: PhaseRow[] }) {
  const t = useTranslations("Dashboard.project");
  const none = useTranslations("Dashboard")("none");
  const locale = useLocale() as AppLocale;
  return (
    <section aria-labelledby="phases-title" className="rounded-lg border bg-card">
      <h2 id="phases-title" className="px-6 py-5 text-lg font-semibold max-md:px-4">
        {t("phases")}
      </h2>
      <div className="relative overflow-x-auto">
        <table data-stack className="w-full min-w-[860px] border-collapse text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className={`${head} pl-6 text-left`}>
                {t("phaseColumns.phase")}
              </th>
              <th scope="col" className={`${head} text-right`}>
                {t("phaseColumns.budget")}
              </th>
              <th scope="col" className={`${head} text-right`}>
                {t("phaseColumns.cost")}
              </th>
              <th scope="col" className={`${head} w-[170px] text-left`}>
                {t("phaseColumns.consumption")}
              </th>
              <th scope="col" className={`${head} text-right`}>
                {t("phaseColumns.hours")}
              </th>
              <th scope="col" className={`${head} pr-6 text-right`}>
                {t("phaseColumns.days")}
              </th>
            </tr>
          </thead>
          <tbody>
            {phases.map(({ id, name, figures: f }, index) => (
              <tr key={id} className="border-b last:border-b-0 hover:bg-status-tint">
                <th scope="row" className="py-3 pr-3 pl-6 text-left font-medium">
                  {name}
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    {t(`phaseState.${f.status}`)}
                  </span>
                </th>
                <td data-label={t("phaseColumns.budget")} className={figure}>
                  {formatEuros(f.valueCents, locale)}
                </td>
                <td data-label={t("phaseColumns.cost")} className={figure}>
                  {formatEuros(f.costCents, locale)}
                </td>
                <td data-label={t("phaseColumns.consumption")} className="px-3 py-3">
                  <ConsumptionBar consumption={f.consumption} light={f.light} index={index} />
                </td>
                <td data-label={t("phaseColumns.hours")} className={figure}>
                  {f.status === "closed" ? none : <RemainingHours hours={f.remainingHours} />}
                </td>
                <td data-label={t("phaseColumns.days")} className={`${figure} pr-6`}>
                  {f.status === "closed" ? none : <DaysLeft days={f.daysToExhaust} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function TeamSection({
  team,
  profiles,
  onlyOwnProjects,
}: {
  team: TeamRow[];
  profiles: MemberProfile[];
  /** In the record, the PM only sees their own projects. */
  onlyOwnProjects: boolean;
}) {
  const t = useTranslations("Dashboard.project");
  const dash = useTranslations("Dashboard");
  const locale = useLocale() as AppLocale;
  // The chosen person stays while the panel closes, so it does not look empty on the way out.
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const profile = profiles.find((p) => p.memberId === selected) ?? null;
  const role = (jobTitle: string, isPm: boolean) =>
    isPm ? t("pmSuffix", { role: jobTitle }) : jobTitle;
  const rate = (cents: number) => t("perHour", { value: formatMoney(cents, locale) });

  return (
    <section aria-labelledby="team-title" className="rounded-lg border bg-card">
      <div className="px-6 py-5 max-md:px-4">
        <h2 id="team-title" className="text-lg font-semibold">
          {t("team")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("teamHelp")}</p>
      </div>
      <div className="relative overflow-x-auto">
        <table data-stack className="w-full min-w-[860px] border-collapse text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className={`${head} pl-6 text-left`}>
                {t("teamColumns.person")}
              </th>
              <th scope="col" className={`${head} text-right`}>
                {t("teamColumns.hours")}
              </th>
              <th scope="col" className={`${head} text-right`}>
                {t("teamColumns.rate")}
              </th>
              <th scope="col" className={`${head} text-right`}>
                {t("teamColumns.cost")}
              </th>
              <th scope="col" className={`${head} pr-6 text-right`}>
                {t("teamColumns.alone")}
              </th>
            </tr>
          </thead>
          <tbody>
            {team.map((person) => (
              <tr key={person.memberId} className="border-b last:border-b-0 hover:bg-status-tint">
                <th scope="row" className="py-2.5 pr-3 pl-6 text-left font-normal">
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(person.memberId);
                      setOpen(true);
                    }}
                    className="rounded-sm text-left font-medium text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/30"
                  >
                    {person.name}
                  </button>
                  <div className="text-xs text-muted-foreground">
                    {role(person.jobTitle, person.isPm)}
                  </div>
                </th>
                <td data-label={t("teamColumns.hours")} className={figure}>
                  {dash("hours", { value: formatHours(person.hoursTenths, locale) })}
                </td>
                <td data-label={t("teamColumns.rate")} className={figure}>
                  {person.rateCents === null ? dash("none") : rate(person.rateCents)}
                </td>
                <td data-label={t("teamColumns.cost")} className={figure}>
                  {formatEuros(person.costCents, locale)}
                </td>
                <td data-label={t("teamColumns.alone")} className={`${figure} pr-6`}>
                  <RemainingHours hours={person.aloneHours} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {team.length === 0 && (
        <p className="border-t px-6 py-8 text-center text-muted-foreground max-md:px-4">
          {t("teamEmpty")}
        </p>
      )}

      <Sheet open={open && profile !== null} onOpenChange={setOpen}>
        <SheetContent closeLabel={t("profile.close")}>
          {profile && (
            <>
              <SheetHeader>
                <SheetTitle>{profile.name}</SheetTitle>
                <SheetDescription>
                  {t("profile.subtitle", {
                    role: role(profile.jobTitle, profile.isPm),
                    value: formatMoney(profile.baseRateCents, locale),
                  })}
                </SheetDescription>
              </SheetHeader>
              <SheetBody>
                <h3 className="mb-2 text-sm font-semibold">{t("profile.lines")}</h3>
                {onlyOwnProjects && (
                  <p className="mb-2 text-xs text-muted-foreground">{t("profile.onlyOwn")}</p>
                )}
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="text-xs text-muted-foreground">
                      <th scope="col" className="border-b pr-2 pb-2 text-left font-medium">
                        {t("profile.projectPhase")}
                      </th>
                      <th scope="col" className="border-b px-2 pb-2 text-right font-medium">
                        {t("profile.hours")}
                      </th>
                      <th scope="col" className="border-b pb-2 pl-2 text-right font-medium">
                        {t("profile.rate")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {profile.lines.map((line) => (
                      <tr
                        key={`${line.projectCode}-${line.phaseName}-${line.rateCents}`}
                        className="border-b last:border-b-0"
                      >
                        <td className="py-2.5 pr-2">
                          <div className="font-medium">{line.projectName}</div>
                          <div className="text-xs text-muted-foreground">{line.phaseName}</div>
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono font-medium whitespace-nowrap tabular-nums">
                          {dash("hours", { value: formatHours(line.hoursTenths, locale) })}
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <span className="font-mono font-medium tabular-nums">
                            {formatMoney(line.rateCents, locale)}
                          </span>
                          {line.rateCents !== profile.baseRateCents && (
                            <div className="text-xs text-warning">{t("profile.diff")}</div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {profile.lines.length === 0 && (
                  <p className="py-6 text-center text-muted-foreground">{t("profile.empty")}</p>
                )}
              </SheetBody>
            </>
          )}
        </SheetContent>
      </Sheet>
    </section>
  );
}
