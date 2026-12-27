import { Suspense } from "react";
import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { LightLabel } from "@/components/dashboard/figures";
import { CostChart } from "@/components/dashboard/cost-chart";
import { ExportButton } from "@/components/dashboard/export-button";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { PhasesTable, TeamSection } from "@/components/dashboard/project-tables";
import { ProjectSkeleton } from "@/components/dashboard/project-skeleton";
import { ViewSwitcher } from "@/components/dashboard/view-switcher";
import { ClientMessages } from "@/i18n/client-messages";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { formatWholeHours } from "@/lib/format/hours";
import { formatPercent } from "@/lib/format/percent";
import { formatEuros } from "@/lib/format/money";
import { ctxCan } from "@/server/auth/context";
import { requireMember } from "@/server/auth/guards";
import { dashboardPms, dashboardProjects, loadProjectDashboard } from "@/server/data/dashboard";
import { forCompany } from "@/server/data/db";
import { appToday } from "@/server/today";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shell.nav");
  return { title: t("dashboard") };
}

type Props = PageProps<"/[locale]/dashboard/projetos/[projeto]">;

// Dashboard › project view (DashboardProjeto.dc.html; Phase 7 decisions). The admin opens any
// project; the PM only their own (the others give "not found").
async function ProjectView({ params }: { params: Props["params"] }) {
  const ctx = await requireMember("dashboard.access");
  const { projeto } = await params;
  if (!ctxCan(ctx, "finance.view", { projectId: projeto })) notFound();
  const admin = ctxCan(ctx, "dashboard.company");
  const db = forCompany(ctx.companyId);

  const [data, projects, pms, t, dash, locale] = await Promise.all([
    loadProjectDashboard(db, appToday(), projeto, admin ? {} : { managedBy: ctx.memberId }),
    dashboardProjects(db, admin ? undefined : ctx.memberId),
    admin ? dashboardPms(db) : Promise.resolve([]),
    getTranslations("Dashboard.project"),
    getTranslations("Dashboard"),
    getLocale() as Promise<AppLocale>,
  ]);
  if (!data) notFound();
  const { project } = data;
  const f = project.figures;
  const euros = (cents: number) => formatEuros(cents, locale);
  const days = f.daysToExhaust;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 rounded-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30"
        >
          <ChevronLeft aria-hidden className="size-4" strokeWidth={1.5} />
          {t("back")}
        </Link>
        <ViewSwitcher
          admin={admin}
          current="project"
          pms={pms.map((p) => ({ id: p.memberId, label: p.name }))}
          pmId={null}
          projects={projects.map((p) => ({ id: p.id, label: `${p.code} · ${p.name}` }))}
          projectId={project.id}
        />
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{project.name}</h1>
          <p className="text-muted-foreground">
            {t("subtitle", {
              code: project.code,
              client: project.client,
              pms: project.pms.map((p) => p.name).join(", "),
              margin: project.targetMarginBp / 100,
            })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <LightLabel
            light={f.light}
            className="h-7 rounded-sm bg-status-tint px-2.5 text-sm font-medium"
          />
          <ExportButton
            label={dash("export.button")}
            query={{ projeto: project.id, lingua: locale }}
          />
        </div>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-4 max-md:grid-cols-2 max-md:gap-2">
        <KpiCard
          size="h1"
          label={t("kpi.value")}
          value={euros(f.valueCents)}
          note={t("kpi.phases", { count: project.phases.length })}
          testId="kpi-value"
        />
        <KpiCard
          size="h1"
          label={t("kpi.cost")}
          value={euros(f.costCents)}
          note={dash("kpi.pending", { value: euros(f.pendingCostCents) })}
          testId="kpi-cost"
        />
        <KpiCard
          size="h1"
          label={t("kpi.available")}
          value={euros(f.availableCents)}
          note={
            f.consumption !== null &&
            t("kpi.consumed", { value: formatPercent(f.consumption, locale) })
          }
          testId="kpi-available"
        />
        <KpiCard
          size="h1"
          label={t("kpi.hours")}
          value={
            f.remainingHours === null
              ? dash("none")
              : dash("hours", { value: formatWholeHours(f.remainingHours, locale) })
          }
          note={
            f.averageRateCents !== null &&
            t("kpi.averageRate", { value: euros(f.averageRateCents) })
          }
          testId="kpi-hours"
        />
        <KpiCard
          size="h1"
          label={t("kpi.days")}
          value={
            !days
              ? dash("none")
              : days.kind === "exhausted"
                ? dash("exhausted")
                : days.kind === "noPace"
                  ? dash("noPace")
                  : dash("days", { count: Math.round(days.days) })
          }
          note={
            f.dailyRateCents ? t("kpi.pace", { value: euros(f.dailyRateCents) }) : t("kpi.noPace")
          }
          testId="kpi-days"
        />
      </div>

      <CostChart
        weeks={data.weeks}
        spendableCents={data.spendableCents}
        pendingCents={data.chartPendingCents}
        reference={data.reference}
      />
      <PhasesTable
        phases={project.phases.map((ph, i) => ({
          id: ph.id,
          name: ph.name,
          figures: f.phases[i]!,
        }))}
      />
      <TeamSection team={data.team} profiles={data.profiles} onlyOwnProjects={!admin} />
    </>
  );
}

export default function ProjectDashboardPage({ params }: Props) {
  return (
    <ClientMessages namespaces={["Dashboard"]}>
      <Suspense fallback={<ProjectSkeleton />}>
        <ProjectView params={params} />
      </Suspense>
    </ClientMessages>
  );
}
