"use client";

import { useState, useTransition } from "react";
import { Plus, X } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { SubmitButton } from "@/components/auth/auth-card";
import { RevealRow } from "@/components/common/reveal";
import { showToast } from "@/components/shell/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Link, useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { formatMoney, moneyInput } from "@/lib/format/money";
import { parseEuros } from "@/lib/schemas/members";
import { projectChangesSchema, type PhaseDraft } from "@/lib/schemas/projects";
import { cn } from "@/lib/utils";
import { saveProjectAction, setPhaseStatusAction } from "@/server/actions/projects";
import type { Person, ProjectDetail, ProjectSummary } from "@/server/data/projects";
import { NewProjectSheet } from "./new-project-sheet";

// Management › Projects and phases (Gestao.dc.html): searchable list on the left and, on the right,
// the project (target margin, PMs), its phases (close and reopen) and the chosen phase's team with
// each person's hourly cost. Changes stay in a draft until "Guardar alterações" (save changes);
// closing and reopening a phase saves at once.

const toInput = moneyInput;

type Draft = {
  targetMarginPct: string;
  pmIds: string[];
  /** `key`: phase id, or "nova-N" for phases not saved yet. */
  phases: (PhaseDraft & { key: string })[];
};

function draftOf(detail: ProjectDetail): Draft {
  return {
    targetMarginPct: String(detail.targetMarginBp / 100),
    pmIds: detail.pms.map((p) => p.memberId),
    phases: detail.phases.map((ph) => ({
      key: ph.id,
      id: ph.id,
      name: ph.name,
      budget: toInput(ph.budgetCents),
      team: ph.team.map((m) => ({ memberId: m.memberId, rate: toInput(m.rateCents) })),
    })),
  };
}

export function ProjectsTab({
  projects,
  detail,
  people,
  canEditProject,
  suggestedCode,
}: {
  projects: ProjectSummary[];
  detail: ProjectDetail | null;
  people: Person[];
  /**
   * Admin: create projects, margin, PMs and new phases. The PM only changes the team and the hourly
   * cost.
   */
  canEditProject: boolean;
  /** Code proposed in "New project". */
  suggestedCode: string;
}) {
  const t = useTranslations("Management.projects");
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const q = query.trim().toLocaleLowerCase();
  const shown = projects.filter(
    (p) =>
      !q ||
      p.name.toLocaleLowerCase().includes(q) ||
      p.code.includes(q) ||
      p.client.toLocaleLowerCase().includes(q),
  );

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(260px,320px)_minmax(0,1fr)]">
      <section aria-label={t("listLabel")} className="flex flex-col rounded-lg border bg-card">
        <div className="flex gap-2 border-b p-3">
          <label htmlFor="projects-q" className="sr-only">
            {t("search")}
          </label>
          <Input
            id="projects-q"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("search")}
          />
          {canEditProject && (
            <Button
              type="button"
              size="icon"
              aria-label={t("newProject")}
              onClick={() => setCreating(true)}
              className="size-9 shrink-0"
            >
              <Plus aria-hidden className="size-4" strokeWidth={1.5} />
            </Button>
          )}
        </div>
        {/* On phones the list scrolls within itself: the chosen project opens right below it. */}
        <ul className="flex flex-col gap-0.5 p-1 max-md:relative max-md:max-h-56 max-md:overflow-y-auto">
          {shown.map((p) => {
            const current = p.id === detail?.id;
            return (
              <li key={p.id}>
                <Link
                  href={{ pathname: "/gestao", query: { separador: "projetos", projeto: p.id } }}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "relative flex flex-col gap-0.5 rounded-md px-3 py-2.5 outline-none transition-colors duration-(--duration-fast) focus-visible:ring-3 focus-visible:ring-ring/30",
                    current ? "bg-status-tint" : "hover:bg-accent",
                  )}
                >
                  {current && (
                    <span
                      aria-hidden
                      className="absolute inset-y-1 left-0 w-[3px] rounded-full bg-primary"
                    />
                  )}
                  <span className="font-mono text-xs text-muted-foreground">{p.code}</span>
                  <span className={current ? "font-semibold" : "font-medium"}>{p.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {(p.pmNames.join(", ") || t("noPm")) +
                      " · " +
                      t("activePhases", { count: p.activePhases })}
                  </span>
                </Link>
              </li>
            );
          })}
          {shown.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground">
              {t("noProjects")}
            </li>
          )}
        </ul>
      </section>

      {!detail && (
        <div className="rounded-lg border bg-card px-6 py-12 text-center text-muted-foreground">
          {t(canEditProject ? "noProjectsYet" : "noOwnProjects")}
        </div>
      )}
      {detail && (
        <ProjectEditor
          key={detail.id}
          detail={detail}
          people={people}
          canEditProject={canEditProject}
        />
      )}
      {canEditProject && (
        <NewProjectSheet
          open={creating}
          onOpenChange={setCreating}
          people={people}
          suggestedCode={suggestedCode}
        />
      )}
    </div>
  );
}

function ProjectEditor({
  detail,
  people,
  canEditProject,
}: {
  detail: ProjectDetail;
  people: Person[];
  canEditProject: boolean;
}) {
  const t = useTranslations("Management.projects");
  const locale = useLocale() as AppLocale;
  const router = useRouter();
  const money = (cents: number) => formatMoney(cents, locale);
  const [draft, setDraft] = useState<Draft>(() => draftOf(detail));
  const [selected, setSelected] = useState<string | null>(detail.phases[0]?.id ?? null);
  const [adding, setAdding] = useState(false);
  const [newPhase, setNewPhase] = useState({ name: "", budget: "" });
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const [toggling, startToggling] = useTransition();
  // After saving, the draft is rebuilt with the data that comes back from the server: new phases
  // now have an id, otherwise "Há alterações por guardar" (unsaved changes) stayed forever (6 Nov
  // 2026 trial). Only after saving, so as not to erase what is still unsaved. Each phase keeps its
  // draft key, so the row does not leave and enter again.
  const [shown, setShown] = useState(detail);
  const [resync, setResync] = useState(false);
  if (detail !== shown) {
    setShown(detail);
    if (resync) {
      setResync(false);
      const fresh = draftOf(detail);
      const keyOf = new Map(draft.phases.map((ph) => [ph.id ?? ph.name, ph.key]));
      setDraft({
        ...fresh,
        phases: fresh.phases.map((ph) => ({
          ...ph,
          key: keyOf.get(ph.id!) ?? keyOf.get(ph.name) ?? ph.key,
        })),
      });
    }
  }
  // There are unsaved changes while the draft differs from what is on the server (each row's key
  // belongs to the screen only).
  const withoutKeys = (d: Draft) => ({ ...d, phases: d.phases.map((ph) => ({ ...ph, key: "" })) });
  const dirty = JSON.stringify(withoutKeys(draft)) !== JSON.stringify(withoutKeys(draftOf(detail)));

  const byId = new Map(people.map((p) => [p.memberId, p]));
  const saved = new Map(detail.phases.map((ph) => [ph.id, ph]));
  const nameOf = (memberId: string) =>
    byId.get(memberId)?.name ??
    detail.pms.find((p) => p.memberId === memberId)?.name ??
    detail.phases.flatMap((ph) => ph.team).find((m) => m.memberId === memberId)?.name ??
    memberId;
  const baseOf = (memberId: string) =>
    byId.get(memberId)?.baseRateCents ??
    detail.phases.flatMap((ph) => ph.team).find((m) => m.memberId === memberId)?.baseRateCents ??
    0;
  const phaseLabel = (name: string) => `${detail.code}-${name}`;
  const total = draft.phases.reduce((sum, ph) => sum + (parseEuros(ph.budget) ?? 0), 0);

  const update = (change: (draft: Draft) => Draft) => {
    setError(null);
    setDraft((current) => change(current));
  };
  const updatePhase = (
    key: string,
    change: (phase: Draft["phases"][number]) => Draft["phases"][number],
  ) => update((d) => ({ ...d, phases: d.phases.map((ph) => (ph.key === key ? change(ph) : ph)) }));

  const phase = draft.phases.find((ph) => ph.key === selected) ?? null;

  /**
   * Suggested hourly cost: the one from the last phase of this project the person was in, or the
   * base one.
   */
  const suggestedRate = (memberId: string, phaseKey: string) => {
    const previous = draft.phases
      .filter((ph) => ph.key !== phaseKey)
      .flatMap((ph) => ph.team.filter((m) => m.memberId === memberId))
      .at(-1);
    return previous?.rate ?? toInput(baseOf(memberId));
  };

  const save = () =>
    startSaving(async () => {
      const changes = {
        projectId: detail.id,
        targetMarginPct: draft.targetMarginPct,
        pmIds: draft.pmIds,
        phases: draft.phases.map((ph) => ({
          id: ph.id,
          name: ph.name,
          budget: ph.budget,
          team: ph.team,
        })),
      };
      const parsed = projectChangesSchema.safeParse(changes);
      if (!parsed.success) {
        setError(t(`errors.${parsed.error.issues[0].message}` as "errors.generic"));
        return;
      }
      const result = await saveProjectAction(changes).catch(() => null);
      if (!result?.ok) {
        const code = result && !result.ok ? result.error : "generic";
        const person = result && !result.ok ? (result.person ?? "") : "";
        setError(t(`errors.${code}` as "errors.teamHasHours", { person }));
        return;
      }
      showToast(
        "success",
        t("saved.title"),
        t("saved.description", { code: detail.code, name: detail.name }),
      );
      setResync(true);
      router.refresh();
    });

  const toggle = (phaseId: string) =>
    startToggling(async () => {
      const current = saved.get(phaseId)!;
      const closing = current.status === "ACTIVE";
      const label = phaseLabel(current.name);
      const result = await setPhaseStatusAction({
        phaseId,
        status: closing ? "CLOSED" : "ACTIVE",
      }).catch(() => null);
      if (!result?.ok) {
        if (result?.error === "pendingHours") {
          showToast(
            "warning",
            t("cantClose.title"),
            t("cantClose.description", { phase: label, weeks: result.pendingWeeks ?? 0 }),
          );
        } else {
          showToast("error", t("errors.title"), t("errors.generic"));
        }
        return;
      }
      showToast(
        closing ? "info" : "success",
        closing ? t("closed.title") : t("reopened.title"),
        closing
          ? t("closed.description", { phase: label })
          : t("reopened.description", { phase: label }),
      );
      router.refresh();
    });

  const pmOptions = people.filter((p) => p.access !== "USER" && !draft.pmIds.includes(p.memberId));
  const teamOptions = phase
    ? people.filter((p) => !phase.team.some((m) => m.memberId === p.memberId))
    : [];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <section
        aria-label={t("detailLabel")}
        className="flex flex-col gap-4 rounded-lg border bg-card p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="font-mono text-xs text-muted-foreground">{detail.code}</div>
            <h2 className="text-lg font-semibold">{detail.name}</h2>
            <div className="text-muted-foreground">{detail.client}</div>
          </div>
          <div className="flex items-end gap-6">
            <div>
              <div className="text-xs text-muted-foreground">{t("phasesValue")}</div>
              <div
                className="font-mono text-lg font-medium tabular-nums"
                data-testid="phases-total"
              >
                {money(total)}
              </div>
            </div>
            {canEditProject ? (
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                {t("margin")}
                <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
                  <Input
                    inputMode="numeric"
                    value={draft.targetMarginPct}
                    onChange={(e) => update((d) => ({ ...d, targetMarginPct: e.target.value }))}
                    className="w-[72px] text-right font-mono tabular-nums"
                  />
                  %
                </span>
              </label>
            ) : (
              // The PM sees the target margin but only the admin changes it.
              <div>
                <div className="text-xs text-muted-foreground">{t("margin")}</div>
                <div
                  className="text-right font-mono text-lg font-medium tabular-nums"
                  data-testid="target-margin"
                >
                  {draft.targetMarginPct} %
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <div className="text-xs text-muted-foreground">{t("pmsTitle")}</div>
          <div className="flex flex-wrap items-center gap-2">
            {draft.pmIds.map((memberId) => (
              <span
                key={memberId}
                className="inline-flex h-[30px] items-center gap-1.5 rounded-full bg-status-tint pr-1 pl-2.5 text-sm font-medium text-primary"
              >
                {nameOf(memberId)}
                {canEditProject && (
                  <button
                    type="button"
                    disabled={draft.pmIds.length <= 1}
                    aria-label={t("removePm", { name: nameOf(memberId) })}
                    onClick={() =>
                      update((d) => ({ ...d, pmIds: d.pmIds.filter((id) => id !== memberId) }))
                    }
                    className="inline-flex size-[22px] items-center justify-center rounded-full outline-none hover:bg-card focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-40"
                  >
                    <X aria-hidden className="size-3" strokeWidth={1.5} />
                  </button>
                )}
              </span>
            ))}
            {draft.pmIds.length === 0 && (
              <span className="text-xs text-warning">{t("noPmWarning")}</span>
            )}
            {canEditProject && pmOptions.length > 0 && (
              <Select
                value=""
                onValueChange={(memberId) =>
                  update((d) => ({ ...d, pmIds: [...d.pmIds, memberId] }))
                }
              >
                <SelectTrigger size="sm" aria-label={t("addPm")} className="text-xs">
                  <SelectValue placeholder={t("addPm")} />
                </SelectTrigger>
                <SelectContent>
                  {pmOptions.map((p) => (
                    <SelectItem key={p.memberId} value={p.memberId}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </div>
        {!canEditProject && <p className="rounded-md bg-status-tint p-3 text-xs">{t("pmNote")}</p>}
      </section>

      <section aria-label={t("phasesTitle")} className="overflow-clip rounded-lg border bg-card">
        <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5 max-md:px-4">
          <h3 className="font-semibold">{t("phasesTitle")}</h3>
          {canEditProject && (
            <Button
              type="button"
              variant="outline"
              className="h-8 px-3"
              onClick={() => {
                setAdding(true);
                setNewPhase({ name: "", budget: "" });
              }}
            >
              {t("newPhase")}
            </Button>
          )}
        </div>
        <div className="relative overflow-x-auto">
          <table data-stack className="w-full min-w-[560px] border-collapse text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col" className="py-2.5 pr-3 pl-5 text-left font-medium">
                  {t("columns.phase")}
                </th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">
                  {t("columns.value")}
                </th>
                <th scope="col" className="px-3 py-2.5 text-left font-medium">
                  {t("columns.team")}
                </th>
                <th scope="col" className="px-3 py-2.5 text-left font-medium">
                  {t("columns.state")}
                </th>
                <th scope="col" className="py-2.5 pr-5 pl-3">
                  <span className="sr-only">{t("columns.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <AnimatePresence initial={false}>
                {draft.phases.map((ph) => {
                  const stored = ph.id ? saved.get(ph.id) : undefined;
                  const status = stored?.status ?? "NEW";
                  const current = ph.key === selected;
                  return (
                    <RevealRow key={ph.key} className={cn("border-t", current && "bg-status-tint")}>
                      <th scope="row" className="py-2 pr-3 pl-5 text-left font-normal">
                        <button
                          type="button"
                          aria-pressed={current}
                          onClick={() => setSelected(ph.key)}
                          className={cn(
                            "rounded-sm text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/30",
                            current && "font-semibold",
                          )}
                        >
                          <span className="font-mono text-xs text-muted-foreground">
                            {detail.code}-
                          </span>
                          {ph.name}
                        </button>
                      </th>
                      <td
                        data-label={t("columns.value")}
                        className="px-3 py-2 text-right font-mono font-medium tabular-nums"
                      >
                        {money(parseEuros(ph.budget) ?? 0)}
                      </td>
                      <td data-label={t("columns.team")} className="px-3 py-2">
                        {t("teamCount", { count: ph.team.length })}
                      </td>
                      <td data-label={t("columns.state")} className="px-3 py-2">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            aria-hidden
                            className={cn(
                              "size-2 rounded-full",
                              status === "ACTIVE"
                                ? "bg-success"
                                : status === "NEW"
                                  ? "bg-warning"
                                  : "bg-muted-foreground",
                            )}
                          />
                          {t(`status.${status}`)}
                        </span>
                      </td>
                      <td className="py-2 pr-5 pl-3 text-right">
                        {stored && (
                          <Button
                            type="button"
                            variant="outline"
                            className="h-8 px-3 text-xs"
                            disabled={toggling}
                            onClick={() => toggle(stored.id)}
                          >
                            {stored.status === "ACTIVE" ? t("close") : t("reopen")}
                          </Button>
                        )}
                      </td>
                    </RevealRow>
                  );
                })}
              </AnimatePresence>
            </tbody>
          </table>
        </div>
        {draft.phases.length === 0 && (
          <div className="px-5 py-8 text-center text-muted-foreground max-md:px-4">
            {t("noPhases")}
          </div>
        )}
        {adding && (
          <div className="flex flex-wrap items-end gap-3 border-t px-5 py-4 max-md:px-4">
            <div className="flex min-w-48 flex-1 flex-col gap-1.5">
              <Label htmlFor="new-phase-name">{t("phaseName")}</Label>
              <Input
                id="new-phase-name"
                autoFocus
                value={newPhase.name}
                placeholder={t("phaseNamePlaceholder")}
                onChange={(e) => setNewPhase((n) => ({ ...n, name: e.target.value }))}
              />
            </div>
            <div className="flex w-40 flex-col gap-1.5">
              <Label htmlFor="new-phase-value">{t("phaseValue")}</Label>
              <Input
                id="new-phase-value"
                inputMode="decimal"
                value={newPhase.budget}
                onChange={(e) => setNewPhase((n) => ({ ...n, budget: e.target.value }))}
                className="text-right font-mono tabular-nums"
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              className="h-10 px-3"
              onClick={() => setAdding(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              className="h-10 px-3.5"
              disabled={!newPhase.name.trim() || parseEuros(newPhase.budget) === null}
              onClick={() => {
                const key = `nova-${Date.now()}`;
                update((d) => ({
                  ...d,
                  phases: [
                    ...d.phases,
                    { key, name: newPhase.name.trim(), budget: newPhase.budget, team: [] },
                  ],
                }));
                setSelected(key);
                setAdding(false);
              }}
            >
              {t("createPhase")}
            </Button>
          </div>
        )}
      </section>

      {phase && (
        <section aria-label={t("teamTitle")} className="rounded-lg border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5 max-md:px-4">
            <div>
              <h3 className="font-semibold">{t("teamTitle")}</h3>
              <div className="text-xs text-muted-foreground">
                {t("teamSub", { phase: phaseLabel(phase.name) })}
              </div>
            </div>
            {teamOptions.length > 0 && (
              <Select
                value=""
                onValueChange={(memberId) =>
                  updatePhase(phase.key, (ph) => ({
                    ...ph,
                    team: [...ph.team, { memberId, rate: suggestedRate(memberId, ph.key) }],
                  }))
                }
              >
                <SelectTrigger size="sm" aria-label={t("addPerson")} className="text-xs">
                  <SelectValue placeholder={t("addPerson")} />
                </SelectTrigger>
                <SelectContent>
                  {teamOptions.map((p) => (
                    <SelectItem key={p.memberId} value={p.memberId}>
                      {p.name} · {t("perHour", { value: money(p.baseRateCents) })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <div className="relative overflow-x-auto">
            <table data-stack="corner" className="w-full min-w-[560px] border-collapse text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col" className="py-2.5 pr-3 pl-5 text-left font-medium">
                    {t("teamColumns.person")}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    {t("teamColumns.base")}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    {t("teamColumns.rate")}
                  </th>
                  <th scope="col" className="w-12 py-2.5 pr-5 pl-3">
                    <span className="sr-only">{t("teamColumns.remove")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <AnimatePresence initial={false}>
                  {phase.team.map((m) => {
                    const name = nameOf(m.memberId);
                    const base = baseOf(m.memberId);
                    const rate = parseEuros(m.rate);
                    return (
                      <RevealRow key={m.memberId} className="border-t">
                        <th scope="row" className="py-2 pr-3 pl-5 text-left font-normal">
                          <div className="font-medium">{name}</div>
                          <div className="text-xs text-muted-foreground">
                            {byId.get(m.memberId)?.jobTitle}
                          </div>
                        </th>
                        <td
                          data-label={t("teamColumns.base")}
                          className="px-3 py-2 text-right font-mono font-medium tabular-nums"
                        >
                          {t("perHour", { value: money(base) })}
                        </td>
                        <td data-label={t("teamColumns.rate")} className="px-3 py-2">
                          <span className="flex items-center justify-end gap-2 max-md:flex-wrap max-md:justify-start">
                            {rate !== null && rate !== base && (
                              <span className="text-xs text-muted-foreground">{t("rateDiff")}</span>
                            )}
                            <Input
                              inputMode="decimal"
                              aria-label={t("rateLabel", { name })}
                              aria-invalid={rate === null}
                              value={m.rate}
                              onChange={(e) =>
                                updatePhase(phase.key, (ph) => ({
                                  ...ph,
                                  team: ph.team.map((x) =>
                                    x.memberId === m.memberId ? { ...x, rate: e.target.value } : x,
                                  ),
                                }))
                              }
                              className="h-9 w-24 text-right font-mono tabular-nums"
                            />
                            <span className="text-muted-foreground">€/h</span>
                          </span>
                        </td>
                        <td className="py-2 pr-5 pl-3 text-right">
                          <button
                            type="button"
                            aria-label={t("removePerson", { name })}
                            onClick={() =>
                              updatePhase(phase.key, (ph) => ({
                                ...ph,
                                team: ph.team.filter((x) => x.memberId !== m.memberId),
                              }))
                            }
                            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30"
                          >
                            <X aria-hidden className="size-4" strokeWidth={1.5} />
                          </button>
                        </td>
                      </RevealRow>
                    );
                  })}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
          {phase.team.length === 0 && (
            <div className="px-5 py-6 text-center text-muted-foreground max-md:px-4">
              {t("teamEmpty")}
            </div>
          )}
          <p className="border-t px-5 py-3 text-xs text-muted-foreground max-md:px-4">
            {t("teamHelp")}
          </p>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        {error && (
          <span role="alert" className="text-sm text-destructive">
            {error}
          </span>
        )}
        {dirty && !error && <span className="text-sm text-warning">{t("dirty")}</span>}
        <SubmitButton
          type="button"
          onClick={save}
          pending={saving}
          pendingLabel={t("saving")}
          disabled={!dirty}
          className="h-10 w-auto px-4.5"
        >
          {t("save")}
        </SubmitButton>
      </div>
    </div>
  );
}
