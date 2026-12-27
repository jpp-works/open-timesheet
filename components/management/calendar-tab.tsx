"use client";

import { useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, Lock, Plus, X } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { RevealItem, RevealRow } from "@/components/common/reveal";
import { showToast } from "@/components/shell/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Link, useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { isWeekend } from "@/lib/dates";
import { formatDayMonth, formatWeekdayShort } from "@/lib/format/dates";
import { cn } from "@/lib/utils";
import {
  addAbsenceTypeAction,
  addActivityAction,
  addCalendarDayAction,
  removeAbsenceTypeAction,
  removeActivityAction,
  removeCalendarDayAction,
  type AddCalendarDayResult,
  type VacationOnDay,
} from "@/server/actions/calendar";
import { unlockVacationAction } from "@/server/actions/vacation";
import type { CalendarRow, CatalogItem } from "@/server/data/calendar";

// Management › Calendar and absences (Gestao.dc.html): the year's public holidays and company days
// (arrows to change year), absence types and internal activities. They save at once. Absence types
// do not have the "Approval" switch: they all need the admin. A company day refused only because of
// vacation shows who has it; approved vacation is unlocked right there, with a reason, and the day
// is set afterwards.

export type CalendarDayView = CalendarRow & { label: string };

type DayType = "MUNICIPAL" | "COMPANY";

export function CalendarTab({
  year,
  days,
  absenceTypes,
  activities,
}: {
  year: number;
  days: CalendarDayView[];
  absenceTypes: CatalogItem[];
  activities: CatalogItem[];
}) {
  const t = useTranslations("Management.calendar");
  const locale = useLocale() as AppLocale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [adding, setAdding] = useState(false);
  const [newDay, setNewDay] = useState<{ date: string; name: string; type: DayType }>({
    date: "",
    name: "",
    type: "MUNICIPAL",
  });
  const [vacationBlock, setVacationBlock] = useState<{
    date: string;
    vacations: VacationOnDay[];
  } | null>(null);
  const [unlockReason, setUnlockReason] = useState("");

  /** Runs an action; on success shows the notice and refreshes the data. */
  const run = (
    action: () => Promise<AddCalendarDayResult>,
    toast: [kind: "success" | "info", title: string, description: string],
    after?: () => void,
  ) =>
    startTransition(async () => {
      const result = await action().catch(() => null);
      if (result && !result.ok && result.error === "dateHasVacation") {
        setVacationBlock({ date: newDay.date, vacations: result.vacations });
        setUnlockReason("");
        return;
      }
      if (!result?.ok) {
        const code = result && !result.ok ? result.error : "generic";
        showToast("error", t("errors.title"), t(`errors.${code}` as "errors.generic"));
        return;
      }
      after?.();
      showToast(...toast);
      router.refresh();
    });

  const inYear = newDay.date.slice(0, 4) === String(year);
  const clash = inYear && days.some((d) => d.date === newDay.date);
  const leapDay = newDay.type === "MUNICIPAL" && newDay.date.slice(5) === "02-29";
  const invalid = !inYear || !newDay.name.trim() || clash || leapDay;
  const hint = clash
    ? t("hint.clash")
    : leapDay
      ? t("hint.leapDay")
      : newDay.type === "MUNICIPAL"
        ? t("hint.municipal")
        : t("hint.company", { year });
  const workdays = days.filter((d) => !isWeekend(d.date)).length;
  // Only shown for the date that was refused.
  const blockShown = vacationBlock && vacationBlock.date === newDay.date ? vacationBlock : null;
  const approvedOnDay = blockShown?.vacations.filter((v) => v.status === "APPROVED") ?? [];

  const unlockVacations = () =>
    startTransition(async () => {
      if (!blockShown) return;
      const result = await unlockVacationAction({
        date: blockShown.date,
        memberIds: approvedOnDay.map((v) => v.memberId),
        reason: unlockReason,
      }).catch(() => null);
      if (!result?.ok) {
        const code = result && !result.ok ? result.error : "generic";
        showToast("error", t("vacationBlock.errorTitle"), t(`vacationBlock.errors.${code}`));
        if (code === "notApproved" || code === "alreadyRequested") setVacationBlock(null);
        return;
      }
      // With vacation still pending approval on that day, the day cannot be set yet.
      const pendingLeft = blockShown.vacations.some((v) => v.status === "SUBMITTED");
      setVacationBlock(null);
      showToast(
        "success",
        t("vacationBlock.unlocked.title"),
        t(
          pendingLeft
            ? "vacationBlock.unlocked.descriptionPending"
            : "vacationBlock.unlocked.description",
          { count: result.people },
        ),
      );
      router.refresh();
    });

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(300px,1fr)]">
      <section aria-label={t("daysTitle")} className="min-w-0 rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5 max-md:px-4">
          <div className="flex items-center gap-3">
            <h2 className="font-semibold">{t("daysTitle")}</h2>
            <div role="group" aria-label={t("year")} className="inline-flex items-center gap-0.5">
              <YearArrow year={year - 1} label={t("prevYear")} icon={ChevronLeft} />
              <span className="min-w-11 text-center font-mono tabular-nums">{year}</span>
              <YearArrow year={year + 1} label={t("nextYear")} icon={ChevronRight} />
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-8 gap-1.5 px-3"
            onClick={() => {
              setAdding(true);
              setNewDay({ date: "", name: "", type: "MUNICIPAL" });
            }}
          >
            <Plus aria-hidden className="size-3.5" strokeWidth={1.5} />
            {t("addDay")}
          </Button>
        </div>

        {adding && (
          <div className="flex flex-wrap items-end gap-2 border-b bg-background px-5 py-3 max-md:px-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor="day-date">{t("date")}</Label>
              <Input
                id="day-date"
                type="date"
                min={`${year}-01-01`}
                max={`${year}-12-31`}
                value={newDay.date}
                onChange={(e) => setNewDay((d) => ({ ...d, date: e.target.value }))}
                className="w-44 font-mono tabular-nums"
              />
            </div>
            <div className="flex min-w-40 flex-1 flex-col gap-1">
              <Label htmlFor="day-name">{t("name")}</Label>
              <Input
                id="day-name"
                value={newDay.name}
                placeholder={t("namePlaceholder")}
                onChange={(e) => setNewDay((d) => ({ ...d, name: e.target.value }))}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label id="day-type-label">{t("type")}</Label>
              <Select
                value={newDay.type}
                onValueChange={(type) => setNewDay((d) => ({ ...d, type: type as DayType }))}
              >
                <SelectTrigger aria-labelledby="day-type-label" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MUNICIPAL">{t("typeOptions.MUNICIPAL")}</SelectItem>
                  <SelectItem value="COMPANY">{t("typeOptions.COMPANY")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button
              type="button"
              variant="ghost"
              className="h-9 px-3"
              onClick={() => setAdding(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              className="h-9 px-3.5"
              disabled={invalid || pending}
              onClick={() => {
                const name = newDay.name.trim();
                run(
                  () => addCalendarDayAction({ ...newDay, name }),
                  ["success", t("dayAdded.title"), t("dayAdded.description", { name })],
                  () => setAdding(false),
                );
              }}
            >
              {t("add")}
            </Button>
            <span
              className={cn(
                "basis-full text-xs",
                clash || leapDay ? "text-warning" : "text-muted-foreground",
              )}
            >
              {hint}
            </span>
          </div>
        )}

        {adding && blockShown && (
          <div
            role="group"
            aria-label={t("vacationBlock.title")}
            className="flex flex-col gap-2 border-b bg-background px-5 py-3 max-md:px-4"
          >
            <p role="alert" className="text-sm font-medium text-warning">
              {t("vacationBlock.title")}
            </p>
            <ul className="flex flex-col gap-0.5 text-sm">
              {blockShown.vacations.map((v) => (
                <li key={v.memberId}>
                  {v.name}{" "}
                  <span className="text-xs text-muted-foreground">
                    · {t(`vacationBlock.status.${v.status}`)}
                  </span>
                </li>
              ))}
            </ul>
            {approvedOnDay.length > 0 ? (
              <>
                <Label htmlFor="vacation-block-reason">
                  {t("vacationBlock.reasonLabel")}{" "}
                  <span className="font-normal text-muted-foreground">
                    {t("vacationBlock.reasonHint")}
                  </span>
                </Label>
                <Textarea
                  id="vacation-block-reason"
                  rows={2}
                  maxLength={500}
                  value={unlockReason}
                  placeholder={t("vacationBlock.reasonPlaceholder")}
                  onChange={(e) => setUnlockReason(e.target.value)}
                  className="min-h-16"
                />
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-9 px-3"
                    onClick={() => setVacationBlock(null)}
                  >
                    {t("cancel")}
                  </Button>
                  <Button
                    type="button"
                    className="h-9 px-3.5"
                    disabled={unlockReason.trim().length === 0 || pending}
                    onClick={unlockVacations}
                  >
                    {t("vacationBlock.submit", { count: approvedOnDay.length })}
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">{t("vacationBlock.pendingOnly")}</p>
            )}
          </div>
        )}

        <div className="relative overflow-x-auto">
          <table data-stack="day" className="w-full min-w-[480px] border-collapse text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col" className="w-28 pt-2.5 pr-3 pb-2 pl-5 text-left font-medium">
                  {t("date")}
                </th>
                <th scope="col" className="px-3 pt-2.5 pb-2 text-left font-medium">
                  {t("name")}
                </th>
                <th scope="col" className="px-3 pt-2.5 pb-2 text-left font-medium">
                  {t("type")}
                </th>
                <th scope="col" className="w-12 pt-2.5 pr-5 pb-2 pl-3">
                  <span className="sr-only">{t("actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <AnimatePresence initial={false}>
                {days.map((d) => {
                  const weekend = isWeekend(d.date);
                  const id = d.id;
                  return (
                    <RevealRow
                      key={`${d.type}-${d.date}-${d.id ?? d.key}`}
                      className={cn("border-t", weekend && "text-muted-foreground")}
                    >
                      <td className="py-2 pr-3 pl-5 whitespace-nowrap">
                        <span className="font-mono tabular-nums">
                          {formatDayMonth(d.date, locale)}
                        </span>{" "}
                        <span className="text-xs text-muted-foreground">
                          {formatWeekdayShort(d.date, locale)}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        {d.label}
                        {weekend && (
                          <span className="ml-2 text-xs text-muted-foreground">{t("weekend")}</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={cn(
                            "inline-flex h-[22px] items-center rounded-sm px-2 text-xs font-medium whitespace-nowrap",
                            d.type === "national" && "bg-secondary text-secondary-foreground",
                            d.type === "municipal" && "bg-status-tint text-primary",
                            d.type === "company" && "bg-primary text-primary-foreground",
                          )}
                        >
                          {t(`typeBadge.${d.type}`)}
                        </span>
                      </td>
                      <td className="py-2 pr-5 pl-3 text-right">
                        {id ? (
                          <RemoveButton
                            label={t("remove", { name: d.label })}
                            disabled={pending}
                            onClick={() =>
                              run(
                                () => removeCalendarDayAction({ id }),
                                [
                                  "info",
                                  t("dayRemoved.title"),
                                  t("dayRemoved.description", { name: d.label }),
                                ],
                              )
                            }
                          />
                        ) : (
                          <span
                            role="img"
                            title={t("automatic")}
                            aria-label={t("automatic")}
                            className="inline-flex size-7 items-center justify-center text-muted-foreground"
                          >
                            <Lock aria-hidden className="size-3.5" strokeWidth={1.5} />
                          </span>
                        )}
                      </td>
                    </RevealRow>
                  );
                })}
              </AnimatePresence>
            </tbody>
          </table>
        </div>
        <p className="border-t px-5 py-3 text-xs text-muted-foreground max-md:px-4">
          {t("summary", { count: days.length, year, workdays })} {t("summaryHelp")}
        </p>
      </section>

      <div className="flex min-w-0 flex-col gap-4">
        <CatalogSection
          id="absence"
          title={t("absenceTitle")}
          subtitle={t("absenceSub")}
          items={absenceTypes}
          newLabel={t("newAbsence")}
          placeholder={t("newAbsencePlaceholder")}
          pending={pending}
          onAdd={(name, done) =>
            run(
              () => addAbsenceTypeAction({ name }),
              ["success", t("absenceAdded.title"), t("absenceAdded.description", { name })],
              done,
            )
          }
          onRemove={(item) =>
            run(
              () => removeAbsenceTypeAction({ id: item.id }),
              ["info", t("absenceRemoved.title"), t("removedDescription", { name: item.name })],
            )
          }
        />
        <CatalogSection
          id="activity"
          title={t("activityTitle")}
          subtitle={t("activitySub")}
          items={activities}
          newLabel={t("newActivity")}
          placeholder={t("newActivityPlaceholder")}
          pending={pending}
          onAdd={(name, done) =>
            run(
              () => addActivityAction({ name }),
              ["success", t("activityAdded.title"), t("activityAdded.description", { name })],
              done,
            )
          }
          onRemove={(item) =>
            run(
              () => removeActivityAction({ id: item.id }),
              ["info", t("activityRemoved.title"), t("removedDescription", { name: item.name })],
            )
          }
        />
      </div>
    </div>
  );
}

function CatalogSection({
  id,
  title,
  subtitle,
  items,
  newLabel,
  placeholder,
  pending,
  onAdd,
  onRemove,
}: {
  id: string;
  title: string;
  subtitle: string;
  items: CatalogItem[];
  newLabel: string;
  placeholder: string;
  pending: boolean;
  onAdd: (name: string, done: () => void) => void;
  onRemove: (item: CatalogItem) => void;
}) {
  const t = useTranslations("Management.calendar");
  const [name, setName] = useState("");
  const trimmed = name.trim();
  const duplicate = items.some(
    (item) => item.name.toLocaleLowerCase("pt") === trimmed.toLocaleLowerCase("pt"),
  );
  const add = () => {
    if (!trimmed || duplicate || pending) return;
    onAdd(trimmed, () => setName(""));
  };

  return (
    <section aria-label={title} className="rounded-lg border bg-card">
      <div className="border-b px-5 py-3.5 max-md:px-4">
        <h2 className="font-semibold">{title}</h2>
        <div className="text-xs text-muted-foreground">{subtitle}</div>
      </div>
      <ul className="text-sm">
        <AnimatePresence initial={false}>
          {items.map((item) => (
            <RevealItem
              key={item.id}
              className="flex items-center gap-3 border-b px-5 py-2.5 max-md:px-4"
            >
              <div className="min-w-0 flex-1">
                <div>{item.name}</div>
                {item.system && (
                  <div className="text-xs text-muted-foreground">{t("systemType")}</div>
                )}
              </div>
              {!item.system && (
                <RemoveButton
                  label={t("remove", { name: item.name })}
                  disabled={pending}
                  onClick={() => onRemove(item)}
                />
              )}
            </RevealItem>
          ))}
        </AnimatePresence>
      </ul>
      <form
        className="flex gap-2 px-5 py-3 max-md:px-4"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <label htmlFor={`new-${id}`} className="sr-only">
          {newLabel}
        </label>
        <Input
          id={`new-${id}`}
          value={name}
          placeholder={placeholder}
          aria-invalid={duplicate}
          onChange={(e) => setName(e.target.value)}
          className="min-w-0 flex-1"
        />
        <Button
          type="submit"
          variant="outline"
          className="h-9 px-3"
          disabled={!trimmed || duplicate || pending}
        >
          {t("add")}
        </Button>
      </form>
      {duplicate && (
        <p className="-mt-1 px-5 pb-3 text-xs text-warning max-md:px-4">{t("hint.duplicate")}</p>
      )}
    </section>
  );
}

function RemoveButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-50"
    >
      <X aria-hidden className="size-3.5" strokeWidth={1.5} />
    </button>
  );
}

function YearArrow({
  year,
  label,
  icon: Icon,
}: {
  year: number;
  label: string;
  icon: typeof ChevronLeft;
}) {
  return (
    <Link
      href={{ pathname: "/gestao", query: { separador: "calendario", ano: String(year) } }}
      aria-label={label}
      scroll={false}
      className="inline-flex size-7 items-center justify-center rounded-md text-foreground outline-none transition-colors duration-(--duration-fast) hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/30"
    >
      <Icon aria-hidden className="size-3.5" strokeWidth={1.5} />
    </Link>
  );
}
