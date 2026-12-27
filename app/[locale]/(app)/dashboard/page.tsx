import { Suspense } from "react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";
import { ExportButton } from "@/components/dashboard/export-button";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { LIGHT_DOT } from "@/components/dashboard/light";
import { ProjectsTable } from "@/components/dashboard/projects-table";
import { ViewSwitcher, type DashboardView } from "@/components/dashboard/view-switcher";
import { ClientMessages } from "@/i18n/client-messages";
import type { AppLocale } from "@/i18n/routing";
import { isProjectOrder, type TrafficLight } from "@/lib/calc";
import { formatLongDate } from "@/lib/format/dates";
import { formatEuros } from "@/lib/format/money";
import { cn } from "@/lib/utils";
import { ctxCan } from "@/server/auth/context";
import { requireMember } from "@/server/auth/guards";
import { dashboardPms, dashboardProjects, loadOverview } from "@/server/data/dashboard";
import { forCompany } from "@/server/data/db";
import { appToday } from "@/server/today";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shell.nav");
  return { title: t("dashboard") };
}

type Props = PageProps<"/[locale]/dashboard">;

const param = (value: string | string[] | undefined) => (typeof value === "string" ? value : null);

// Dashboard › overview (Dashboard.dc.html; Phase 7 decisions). The admin sees the whole company or
// one PM's projects (?vista=pm&pm=…); the PM sees their own. The order comes in ?ordem=.
async function Overview({ searchParams }: { searchParams: Props["searchParams"] }) {
  const ctx = await requireMember("dashboard.access");
  const params = await searchParams;
  const admin = ctxCan(ctx, "dashboard.company");
  const db = forCompany(ctx.companyId);
  const today = appToday();
  const asked = param(params.ordem);
  const order = isProjectOrder(asked) ? asked : "critical";

  const pms = admin ? await dashboardPms(db) : [];
  const byPm = admin && param(params.vista) === "pm" && pms.length > 0;
  const pm = byPm ? (pms.find((p) => p.memberId === param(params.pm)) ?? pms[0]!) : null;
  const managedBy = admin ? pm?.memberId : ctx.memberId;
  const view: DashboardView = admin ? (byPm ? "pm" : "company") : "mine";

  const [overview, projects, t, locale] = await Promise.all([
    loadOverview(db, today, { managedBy, order }),
    dashboardProjects(db, admin ? undefined : ctx.memberId),
    getTranslations("Dashboard"),
    getLocale() as Promise<AppLocale>,
  ]);
  const c = overview.company;
  const euros = (cents: number) => formatEuros(cents, locale);
  const query: Record<string, string> = pm ? { vista: "pm", pm: pm.memberId } : {};
  const title =
    view === "pm"
      ? t("title.pm", { name: pm!.name })
      : view === "mine"
        ? t("title.mine")
        : t("title.company");
  const legend: [TrafficLight, string][] = [
    ["green", t("kpi.inside", { count: c.lights.green })],
    ["amber", t("kpi.warning", { count: c.lights.amber })],
    ["red", t("kpi.exceeded", { count: c.lights.red })],
  ];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="text-muted-foreground">
            {t("subtitle", { date: formatLongDate(today, locale) })}
          </p>
        </div>
        <ViewSwitcher
          admin={admin}
          current={view}
          pms={pms.map((p) => ({ id: p.memberId, label: p.name }))}
          pmId={pm?.memberId ?? null}
          projects={projects.map((p) => ({ id: p.id, label: `${p.code} · ${p.name}` }))}
          projectId={null}
        />
      </div>

      {/* Switching views (company, PM): cross-fade in `base` (DESIGN.md 9.2). */}
      <div
        key={`${view}-${pm?.memberId ?? ""}`}
        className="flex animate-in flex-col gap-6 duration-(--duration-base) ease-out fade-in-0"
      >
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4 max-md:grid-cols-2 max-md:gap-2">
          <KpiCard
            label={t("kpi.active")}
            value={c.projectCount}
            testId="kpi-active"
            note={
              <span className="flex flex-wrap gap-3">
                {legend.map(([light, text]) => (
                  <span key={light} className="inline-flex items-center gap-1.5">
                    <span aria-hidden className={cn("size-2 rounded-full", LIGHT_DOT[light])} />
                    {text}
                  </span>
                ))}
              </span>
            }
          />
          <KpiCard
            label={t("kpi.value")}
            value={euros(c.valueCents)}
            testId="kpi-value"
            note={
              c.averageTargetMarginBp !== null &&
              t("kpi.averageMargin", { value: Math.round(c.averageTargetMarginBp / 100) })
            }
          />
          <KpiCard
            label={t("kpi.cost")}
            value={euros(c.costCents)}
            testId="kpi-cost"
            note={t("kpi.pending", { value: euros(c.pendingCostCents) })}
          />
          <KpiCard
            label={t("kpi.available")}
            value={euros(c.availableCents)}
            testId="kpi-available"
            note={t("kpi.availableNote")}
          />
        </div>

        <ProjectsTable
          rows={overview.projects}
          order={order}
          query={query}
          actions={
            <ExportButton
              label={t("export.button")}
              query={{ ...query, ...(order !== "critical" && { ordem: order }), lingua: locale }}
            />
          }
        />
      </div>
    </>
  );
}

export default function DashboardPage({ searchParams }: Props) {
  return (
    <ClientMessages namespaces={["Dashboard"]}>
      <Suspense fallback={<DashboardSkeleton />}>
        <Overview searchParams={searchParams} />
      </Suspense>
    </ClientMessages>
  );
}
