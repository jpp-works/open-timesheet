import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CalendarTab } from "@/components/management/calendar-tab";
import { ManagementTabs } from "@/components/management/management-tabs";
import { ProjectsTab } from "@/components/management/projects-tab";
import { SettingsTab } from "@/components/management/settings-tab";
import { UsersTable } from "@/components/management/users-table";
import { Skeleton } from "@/components/ui/skeleton";
import { ClientMessages } from "@/i18n/client-messages";
import { requireMember } from "@/server/auth/guards";
import { managementTabsFor, resolveManagementTab } from "@/server/auth/management";
import { loadCalendarAdmin } from "@/server/data/calendar";
import { forCompany } from "@/server/data/db";
import { loadMembers } from "@/server/data/members";
import { nextProjectCode } from "@/lib/schemas/projects";
import { loadPeople, loadProjectDetail, loadProjectList } from "@/server/data/projects";
import { loadSettings } from "@/server/data/settings";
import { loadCarryOver } from "@/server/data/vacation-year";
import { appToday } from "@/server/today";
import { yearOf } from "@/lib/dates";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shell.nav");
  return { title: t("management") };
}

type Props = PageProps<"/[locale]/gestao">;

// Management (Gestao.dc.html): the admin sees all four tabs; the PM only Projects and phases, for
// their own projects. The tab comes in the address (?separador=projetos).
async function Management({ searchParams }: { searchParams: Props["searchParams"] }) {
  const ctx = await requireMember("management.access");
  const { separador, projeto, ano } = await searchParams;
  const tab = resolveManagementTab(ctx.role, typeof separador === "string" ? separador : null)!;
  const t = await getTranslations("Management");

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="text-muted-foreground">
            {t(ctx.role === "ADMIN" ? "subtitle.admin" : "subtitle.pm")}
          </p>
        </div>
        <ManagementTabs tabs={managementTabsFor(ctx.role)} active={tab} />
      </div>
      {/* Switching tabs: cross-fade in `base` (DESIGN.md 9.2). */}
      <div key={tab} className="animate-in duration-(--duration-base) ease-out fade-in-0">
        {tab === "utilizadores" ? (
          <UsersTab companyId={ctx.companyId} />
        ) : tab === "projetos" ? (
          <ProjectsTabServer ctx={ctx} projectId={typeof projeto === "string" ? projeto : null} />
        ) : tab === "calendario" ? (
          <CalendarTabServer
            companyId={ctx.companyId}
            year={typeof ano === "string" ? ano : null}
          />
        ) : (
          <SettingsTabServer companyId={ctx.companyId} />
        )}
      </div>
    </>
  );
}

async function UsersTab({ companyId }: { companyId: string }) {
  const today = appToday();
  const db = forCompany(companyId);
  const [{ members, companyWeeklyTenths }, carryOver] = await Promise.all([
    loadMembers(db, today),
    loadCarryOver(db, today),
  ]);
  return (
    <UsersTable
      members={members}
      today={today}
      companyWeeklyTenths={companyWeeklyTenths}
      carryOver={carryOver}
    />
  );
}

async function ProjectsTabServer({
  ctx,
  projectId,
}: {
  ctx: Awaited<ReturnType<typeof requireMember>>;
  projectId: string | null;
}) {
  const db = forCompany(ctx.companyId);
  const admin = ctx.role === "ADMIN";
  const scope = admin ? {} : { managedBy: ctx.memberId };
  const [projects, people] = await Promise.all([loadProjectList(db, scope), loadPeople(db)]);
  const chosen = projects.find((p) => p.id === projectId) ?? projects[0];
  const detail = chosen ? await loadProjectDetail(db, chosen.id, scope) : null;
  // The suggested code takes every company project into account (only the admin creates them).
  const suggestedCode = nextProjectCode(
    projects.map((p) => p.code),
    Number(appToday().slice(0, 4)),
  );
  return (
    <ProjectsTab
      projects={projects}
      detail={detail}
      people={people}
      canEditProject={admin}
      suggestedCode={suggestedCode}
    />
  );
}

async function CalendarTabServer({ companyId, year }: { companyId: string; year: string | null }) {
  // ?ano=2027; defaults to the current year.
  const asked = Number(year);
  const chosen =
    Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : yearOf(appToday());
  const [data, holidays] = await Promise.all([
    loadCalendarAdmin(forCompany(companyId), chosen),
    getTranslations("Holidays"),
  ]);
  const days = data.days.map((d) => ({ ...d, label: d.key ? holidays(d.key) : d.name! }));
  return (
    <CalendarTab
      year={data.year}
      days={days}
      absenceTypes={data.absenceTypes}
      activities={data.activities}
    />
  );
}

async function SettingsTabServer({ companyId }: { companyId: string }) {
  const view = await loadSettings(forCompany(companyId), appToday());
  return <SettingsTab view={view} />;
}

function ManagementSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Skeleton className="h-8 w-32 rounded-sm" />
          <Skeleton className="h-5 w-96 max-w-full rounded-sm" />
        </div>
        <Skeleton className="h-[42px] w-[480px] max-w-full rounded-lg" />
      </div>
      <Skeleton className="h-96 w-full rounded-lg" />
    </div>
  );
}

export default function ManagementPage({ searchParams }: Props) {
  return (
    <ClientMessages namespaces={["Management", "Toasts"]}>
      <Suspense fallback={<ManagementSkeleton />}>
        <Management searchParams={searchParams} />
      </Suspense>
    </ClientMessages>
  );
}
