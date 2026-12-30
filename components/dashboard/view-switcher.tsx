"use client";

import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

// Dashboard view switcher (Dashboard.dc.html; Phase 7 decisions). Admin: Company | By PM | Project;
// PM: My projects | Project. "Project" opens the list of visible projects and leads to that
// project's view.

export type DashboardView = "company" | "pm" | "mine" | "project";

type Option = { id: string; label: string };

const segment =
  "inline-flex h-8 items-center rounded-full px-3 font-medium max-md:h-10 max-md:px-2.5 max-md:text-sm outline-none transition-colors duration-(--duration-fast) focus-visible:ring-3 focus-visible:ring-ring/30";

export function ViewSwitcher({
  admin,
  current,
  pms,
  pmId,
  projects,
  projectId,
}: {
  admin: boolean;
  current: DashboardView;
  pms: Option[];
  pmId: string | null;
  projects: Option[];
  projectId: string | null;
}) {
  const t = useTranslations("Dashboard");
  const router = useRouter();
  const tab = (view: DashboardView, label: string, query: Record<string, string>) => (
    <Link
      href={{ pathname: "/dashboard", query }}
      aria-current={current === view ? "page" : undefined}
      className={cn(segment, current === view ? "bg-card shadow-xs" : "hover:bg-card/60")}
    >
      {label}
    </Link>
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        role="group"
        data-tour="dashboard-view"
        aria-label={t("view")}
        className="inline-flex max-w-full flex-wrap gap-1 rounded-3xl bg-secondary p-1"
      >
        {admin ? (
          <>
            {tab("company", t("views.company"), {})}
            {tab("pm", t("views.pm"), { vista: "pm", ...(pmId && { pm: pmId }) })}
          </>
        ) : (
          tab("mine", t("views.mine"), {})
        )}
        <Select
          value={projectId ?? ""}
          onValueChange={(id) =>
            router.push({ pathname: "/dashboard/projetos/[projeto]", params: { projeto: id } })
          }
        >
          <SelectTrigger
            size="sm"
            aria-label={t("projectLabel")}
            className={cn(
              "h-8 max-w-64 min-w-0 rounded-full border-0 font-medium shadow-none [&>span]:truncate",
              current === "project" ? "bg-card shadow-xs" : "bg-transparent hover:bg-card/60",
            )}
          >
            <SelectValue placeholder={t("views.project")} />
          </SelectTrigger>
          <SelectContent>
            {projects.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {admin && current === "pm" && pms.length > 0 && (
        <Select
          value={pmId ?? undefined}
          onValueChange={(id) =>
            router.push({ pathname: "/dashboard", query: { vista: "pm", pm: id } })
          }
        >
          <SelectTrigger aria-label={t("pmLabel")} className="h-10 font-medium">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {pms.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}
