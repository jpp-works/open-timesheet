"use client";

import { useRef, useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { SubmitButton } from "@/components/auth/auth-card";
import { RevealRow } from "@/components/common/reveal";
import { showToast } from "@/components/shell/toaster";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { checkWeek, overtimeTenths, parseHours, type GridDay } from "@/lib/calc";
import { addDays, isoWeek, mondayOf, type IsoDate } from "@/lib/dates";
import { formatDayRange, formatWeekRange } from "@/lib/format/dates";
import { formatHours } from "@/lib/format/hours";
import { cn } from "@/lib/utils";
import {
  addLineAction,
  copyPreviousWeekAction,
  removeLineAction,
  requestAbsenceAction,
  saveCellAction,
  submitWeekAction,
  type CellError,
} from "@/server/actions/timesheet";
import type { GridLine, LineTarget, WeekView } from "@/server/data/timesheet";
import { AddLineMenu, type LineOptions } from "./add-line-menu";
import { lineLabel } from "./line-label";
import { UnlockSheet } from "./unlock-sheet";
import { useAutosave } from "./use-autosave";

// Weekly grid (Main.dc.html; DESIGN.md 10): the person's lines, automatic public holiday and
// vacation lines, totals per day and per week. 0.5 h cells with autosave and optimistic update
// (DESIGN.md 9.4). Blocked days in muted, with the reason for screen readers; today in primary in
// the header; numbers in mono.

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

type Direction = "prev" | "next" | null;

export type WeekQuery = { semana: string; ano?: string };

type Props = {
  view: WeekView;
  options: LineOptions;
  today: IsoDate;
  /** Name of each public holiday or company day of the week, already translated. */
  holidayNames: Record<IsoDate, string>;
  /** Address of the previous and next week (with the calendar year, if chosen). */
  prevWeek: WeekQuery;
  nextWeek: WeekQuery;
};

export function WeekGrid(props: Props) {
  // Previous / next week: the content slides 8 px in the arrow's direction (DESIGN.md 9.2). The
  // rest of the state belongs to the week: it starts over when the week changes.
  const [direction, setDirection] = useState<Direction>(null);
  return (
    <WeekEditor
      // Another week, or the same one after submitting or after an unlock: the state starts over
      // with the new data.
      key={[
        props.view.monday,
        String(props.view.submittedAt),
        props.view.editableDays.join(),
        props.view.pendingUnlocks.length,
      ].join(":")}
      {...props}
      direction={direction}
      onNavigate={setDirection}
    />
  );
}

const cellKey = (lineId: string, date: IsoDate) => `${lineId}|${date}`;

function WeekEditor({
  view,
  options: initialOptions,
  today,
  holidayNames,
  prevWeek,
  nextWeek,
  direction,
  onNavigate,
}: Props & { direction: Direction; onNavigate: (direction: Direction) => void }) {
  const t = useTranslations("Timesheet");
  const locale = useLocale() as AppLocale;
  const hours = (tenths: number) => formatHours(tenths, locale);
  const { week } = isoWeek(view.monday);
  const dayLabel = (i: number) => t(`weekdays.${WEEKDAYS[i]}`);

  const [lines, setLines] = useState(view.lines);
  const [options, setOptions] = useState(initialOptions);
  // Text being typed in a cell (until leaving it) and errors per cell.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, CellError>>({});
  const [busy, startTransition] = useTransition();
  const [submitting, startSubmit] = useTransition();
  // The direction this week came in from, fixed when it appears: only the new week slides. The one
  // on screen does not repeat its entry when the arrow is pressed (it flickered on the first click,
  // 20 Nov 2026).
  const [entrance] = useState(direction);
  const [unlockOpen, setUnlockOpen] = useState(false);
  // Below `md`, one day at a time (DESIGN.md 10): opens on today or, in another week, on the first
  // working day. On a computer all of them show.
  const [phoneDay, setPhoneDay] = useState(() => {
    const now = view.days.findIndex((d) => d.date === today);
    return Math.max(0, now >= 0 ? now : view.days.findIndex((d) => d.block === null));
  });
  const onlyPhoneDay = (i: number) => i !== phoneDay && "max-md:hidden";
  const router = useRouter();
  // Last value confirmed by the server, to go back to if saving fails.
  const confirmed = useRef(new Map<string, number>());

  const editableDays = new Set(view.editableDays);
  const weekOpen = !view.submittedAt;
  // An absence already requested stays closed until it is decided (or unlocked).
  const requested = (line: GridLine) =>
    line.target.kind === "absence" && (line.status === "SUBMITTED" || line.status === "APPROVED");
  // On a blocked day only the cell that already had hours stays open, so they can be set to 0 (what
  // came from the server counts, so the field does not disappear while typing).
  const savedTenths = (line: GridLine, day: GridDay) =>
    view.lines.find((l) => l.id === line.id)?.cells.find((c) => c.date === day.date)?.tenths ?? 0;
  const cellEditable = (line: GridLine, day: GridDay) =>
    (day.maxTenths > 0 || savedTenths(line, day) > 0) &&
    !requested(line) &&
    editableDays.has(day.date);
  // "Pedir" (request) an absence on its own: only in weeks after the current one, not submitted
  // yet.
  const futureWeek = view.monday > mondayOf(today);

  const entered = new Map(
    view.days.map((day, i) => [day.date, lines.reduce((sum, l) => sum + l.cells[i].tenths, 0)]),
  );
  const check = checkWeek(view.days, entered, view.weeklyTenths);

  const setCell = (lineId: string, date: IsoDate, tenths: number) =>
    setLines((current) =>
      current.map((line) => {
        if (line.id !== lineId) return line;
        const cells = line.cells.map((c) => (c.date === date ? { ...c, tenths } : c));
        return { ...line, cells, totalTenths: cells.reduce((sum, c) => sum + c.tenths, 0) };
      }),
    );
  const setError = (key: string, error: CellError | null) =>
    setErrors((current) => {
      const next = { ...current };
      if (error) next[key] = error;
      else delete next[key];
      return next;
    });
  const dropDraft = (key: string) =>
    setDrafts((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });

  const errorText = (error: CellError, day?: GridDay) =>
    error === "dayLimit"
      ? t("errors.dayLimit", { hours: hours(day?.maxTenths ?? 0) })
      : t(`errors.${error}`);

  /** A day's refused value: on phones the field may be hidden. */
  const dayError = (day: GridDay) =>
    lines.map((line) => errors[cellKey(line.id, day.date)]).find(Boolean);
  const phoneError = dayError(view.days[phoneDay]);

  const autosave = useAutosave<{ lineId: string; date: IsoDate; text: string; tenths: number }>(
    async (key, payload) => {
      const result = await saveCellAction({
        monday: view.monday,
        lineId: payload.lineId,
        date: payload.date,
        hours: payload.text,
      }).catch(() => ({ ok: false as const, error: "generic" as const }));
      if (result.ok) {
        confirmed.current.set(key, payload.tenths);
        return;
      }
      // Failed: the value goes back to the last saved one and the reason shows.
      const line = view.lines.find((l) => l.id === payload.lineId);
      const before =
        confirmed.current.get(key) ?? line?.cells.find((c) => c.date === payload.date)?.tenths ?? 0;
      setCell(payload.lineId, payload.date, before);
      dropDraft(key);
      showToast(
        "error",
        t("errorTitle"),
        errorText(
          result.error,
          view.days.find((d) => d.date === payload.date),
        ),
      );
    },
  );

  const onCellChange = (line: GridLine, dayIndex: number, text: string) => {
    const day = view.days[dayIndex];
    const key = cellKey(line.id, day.date);
    setDrafts((current) => ({ ...current, [key]: text }));
    const parsed = parseHours(text);
    if (!parsed.ok) {
      setError(key, parsed.error);
      autosave.cancel(key);
      return;
    }
    const others = (entered.get(day.date) ?? 0) - line.cells[dayIndex].tenths;
    if (others + parsed.tenths > day.maxTenths) {
      setError(key, "dayLimit");
      autosave.cancel(key);
      return;
    }
    setError(key, null);
    setCell(line.id, day.date, parsed.tenths);
    autosave.schedule(key, { lineId: line.id, date: day.date, text, tenths: parsed.tenths });
  };

  const onCellBlur = (key: string) => {
    autosave.flush(key);
    if (!errors[key]) dropDraft(key);
  };

  const removeOption = (targets: LineTarget[]) => {
    const keys = new Set(targets.map((target) => lineLabel(target, t).key));
    setOptions((current) => ({
      phases: current.phases.filter((o) => !keys.has(lineLabel(o, t).key)),
      internal: current.internal.filter((o) => !keys.has(lineLabel(o, t).key)),
      absences: current.absences.filter((o) => !keys.has(lineLabel(o, t).key)),
    }));
  };

  const appendLines = (newLines: GridLine[]) => {
    setLines((current) => [...current, ...newLines]);
    removeOption(newLines.map((l) => l.target));
  };

  const addLine = (target: LineTarget) =>
    startTransition(async () => {
      const result = await addLineAction({ monday: view.monday, target }).catch(() => null);
      if (!result?.ok) {
        showToast("error", t("errorTitle"), t("errors.generic"));
        return;
      }
      appendLines(result.lines);
      showToast("success", t("lineAdded"), lineLabel(target, t).title);
    });

  const copyPrevious = () =>
    startTransition(async () => {
      const result = await copyPreviousWeekAction({ monday: view.monday }).catch(() => null);
      const previous = isoWeek(addDays(view.monday, -7)).week;
      if (!result?.ok) {
        showToast("error", t("errorTitle"), t("errors.generic"));
        return;
      }
      if (result.lines.length === 0) {
        showToast("info", t("nothingToCopy", { week: previous }));
        return;
      }
      appendLines(result.lines);
      showToast("info", t("copied.title", { week: previous }), t("copied.description"));
    });

  const requestAbsence = (line: GridLine) =>
    startTransition(async () => {
      const result = await requestAbsenceAction({ monday: view.monday, lineId: line.id }).catch(
        () => null,
      );
      if (!result?.ok) {
        showToast("error", t("errorTitle"), t("errors.generic"));
        return;
      }
      setLines((current) =>
        current.map((l) =>
          l.id === line.id ? { ...l, status: result.approved ? "APPROVED" : "SUBMITTED" } : l,
        ),
      );
      const values = {
        name: lineLabel(line.target, t).title,
        period: formatDayRange(result.from, result.to, locale, {
          and: t("range.and"),
          to: t("range.to"),
        }),
      };
      if (result.approved) {
        showToast("success", t("absenceApproved.title"), t("absenceApproved.description", values));
      } else {
        showToast("info", t("absenceSent.title"), t("absenceSent.description", values));
      }
    });

  const removeLine = (line: GridLine) =>
    startTransition(async () => {
      const result = await removeLineAction({ monday: view.monday, lineId: line.id }).catch(
        () => null,
      );
      if (!result?.ok) {
        showToast("error", t("errorTitle"), t("errors.generic"));
        return;
      }
      setLines((current) => current.filter((l) => l.id !== line.id));
      setOptions((current) => {
        const group =
          line.target.kind === "phase"
            ? "phases"
            : line.target.kind === "internal"
              ? "internal"
              : "absences";
        return { ...current, [group]: [...current[group], line.target] };
      });
      showToast("info", t("lineRemoved"), lineLabel(line.target, t).title);
    });

  // Submitted for the first time, or again after correcting rejected lines or unlocked days.
  const submittable =
    weekOpen ||
    lines.some(
      (l) => (l.status === "DRAFT" || l.status === "REJECTED") && l.cells.some((c) => c.tenths > 0),
    );
  const warnIncomplete = (missing: number, expected: number) =>
    showToast(
      "warning",
      t("incomplete.title"),
      t("incomplete.description", { hours: hours(missing), expected: hours(expected) }),
    );

  const submit = () =>
    startSubmit(async () => {
      // First, whatever was still unsaved.
      await autosave.flushAll();
      if (check.missingTenths > 0) {
        warnIncomplete(check.missingTenths, check.expectedTenths);
        return;
      }
      const result = await submitWeekAction({ monday: view.monday }).catch(() => null);
      if (!result) {
        showToast("error", t("errorTitle"), t("errors.generic"));
      } else if (!result.ok) {
        if (result.error === "incomplete") {
          warnIncomplete(result.missingTenths, result.expectedTenths);
        } else if (result.error === "overLimit") {
          showToast("warning", t("incomplete.title"), t("overLimit"));
        } else if (result.error === "phaseClosed") {
          showToast("warning", t("submitBlocked"), t("phaseClosed", { phase: result.phase }));
        } else if (result.error === "locked") {
          // Already submitted (in another tab, window or device): says so and shows the week as it
          // is, instead of asking to try again.
          showToast("info", t("alreadySubmitted.title"), t("alreadySubmitted.description"));
          router.refresh();
        } else {
          showToast("error", t("errorTitle"), t("errors.generic"));
        }
      } else {
        onNavigate(null);
        showToast(
          "success",
          t("submittedToast.title", { week }),
          result.autoApproved ? t("submittedToast.autoApproved") : t("submittedToast.description"),
          { celebrate: true },
        );
        router.refresh();
      }
    });

  const status = view.status === "DRAFT" ? null : t(`status.${view.status}`);
  const period = (from: IsoDate, to: IsoDate) =>
    formatDayRange(from, to, locale, { and: t("range.and"), to: t("range.to") });
  /** Open days, with consecutive ones joined: "25 e 26 nov", "2 nov, 4 a 6 nov". */
  const openPeriods = (dates: IsoDate[]) => {
    const runs: [IsoDate, IsoDate][] = [];
    for (const date of dates) {
      const last = runs.at(-1);
      if (last && addDays(last[1], 1) === date) last[1] = date;
      else runs.push([date, date]);
    }
    return runs.map(([from, to]) => period(from, to)).join(", ");
  };

  // Request an unlock: working days still closed in a submitted week, and their phases.
  const unlockDays = view.submittedAt
    ? view.days
        .map((day, i) => ({ day, i }))
        .filter(({ day }) => day.block === null && !editableDays.has(day.date))
        .map(({ day, i }) => ({
          value: day.date,
          label: `${dayLabel(i)} ${period(day.date, day.date)}`,
        }))
    : [];
  const unlockPhases = lines.flatMap((line) =>
    line.target.kind === "phase"
      ? [
          {
            value: line.target.phaseId,
            ...lineLabel(line.target, t),
            label: lineLabel(line.target, t).title,
          },
        ]
      : [],
  );
  const canRequestUnlock = unlockDays.length > 0 && unlockPhases.length > 0;

  return (
    <section aria-labelledby="week-title" className="min-w-0 rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5 max-md:px-4">
        <div className="flex items-center gap-2" data-tour="week-nav">
          <WeekArrow
            href={prevWeek}
            label={t("prevWeek")}
            onClick={() => onNavigate("prev")}
            icon={ChevronLeft}
          />
          <div>
            <h1 id="week-title" className="text-lg font-semibold">
              {t("week", { week })}
            </h1>
            <p className="text-xs text-muted-foreground">
              {formatWeekRange(view.monday, addDays(view.monday, 6), locale)}
              {status && ` · ${status}`}
            </p>
            {view.pendingUnlocks.map((u) => (
              <p key={u.from} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span aria-hidden className="size-1.5 rounded-full bg-warning" />
                {t("unlock.pending", { period: period(u.from, u.to) })}
              </p>
            ))}
            {/* Submitted week with open days (unlock or rejected line): says which ones and
                that it has to be submitted again (6 Nov 2026 trial). */}
            {view.submittedAt && view.editableDays.length > 0 && (
              <p className="flex items-center gap-1.5 text-xs text-foreground">
                <span aria-hidden className="size-1.5 rounded-full bg-primary" />
                {t("unlock.open", { days: openPeriods(view.editableDays) })}
              </p>
            )}
          </div>
          <WeekArrow
            href={nextWeek}
            label={t("nextWeek")}
            onClick={() => onNavigate("next")}
            icon={ChevronRight}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2" data-tour="submit-week">
          {canRequestUnlock && (
            <Button
              type="button"
              variant="outline"
              className="h-10 px-4"
              onClick={() => setUnlockOpen(true)}
            >
              {t("unlock.button")}
            </Button>
          )}
          {submittable ? (
            <SubmitButton
              type="button"
              onClick={submit}
              pending={submitting}
              pendingLabel={t("submitting")}
              disabled={busy}
              className="h-10 w-auto px-5"
            >
              {t("submit")}
            </SubmitButton>
          ) : (
            <Button className="h-10 px-5" disabled>
              {view.status === "APPROVED" ? t("approved") : t("submitted")}
            </Button>
          )}
        </div>
        {canRequestUnlock && (
          <UnlockSheet
            open={unlockOpen}
            onOpenChange={setUnlockOpen}
            monday={view.monday}
            days={unlockDays}
            phases={unlockPhases}
            onDone={(result) => {
              const text = period(result.from, result.to);
              if (result.approved) {
                showToast(
                  "success",
                  t("unlock.approved.title"),
                  t("unlock.approved.description", { period: text }),
                );
              } else {
                showToast(
                  "info",
                  t("unlock.sent.title"),
                  t("unlock.sent.description", { period: text }),
                );
              }
              router.refresh();
            }}
          />
        )}
      </div>

      <div
        data-tour="grid"
        className={cn(
          // relative: the screen-reader-only texts (absolute) stay inside the clipping.
          "relative overflow-x-auto px-6 max-md:px-4",
          entrance &&
            "animate-in duration-(--duration-base) ease-out fade-in-0 motion-reduce:animate-none",
          entrance === "next" && "slide-in-from-right-2",
          entrance === "prev" && "slide-in-from-left-2",
        )}
      >
        <div
          role="group"
          aria-label={t("pickDay")}
          className="mb-3 grid grid-cols-7 gap-1 rounded-lg bg-secondary p-1 md:hidden"
        >
          {view.days.map((day, i) => {
            const total = (entered.get(day.date) ?? 0) + day.autoTenths;
            const error = dayError(day);
            return (
              <button
                key={day.date}
                type="button"
                aria-pressed={i === phoneDay}
                onClick={() => setPhoneDay(i)}
                className={cn(
                  "flex flex-col items-center rounded-md py-1.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/30",
                  i === phoneDay && "bg-card shadow-xs",
                  day.block === "weekend" && "text-muted-foreground",
                  error && "text-destructive ring-1 ring-destructive ring-inset",
                )}
              >
                <span className="text-xs">{dayLabel(i)}</span>
                <span className={cn("text-sm font-semibold", day.date === today && "text-primary")}>
                  {Number(day.date.slice(8))}
                </span>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {total > 0 ? `${hours(total)} h` : "–"}
                </span>
                {error && <span className="sr-only">{errorText(error, day)}</span>}
              </button>
            );
          })}
        </div>
        {/* On a computer the reason shows on hover; on phones it has to be visible. */}
        {phoneError && (
          <p className="mb-3 text-sm text-destructive md:hidden">
            {errorText(phoneError, view.days[phoneDay])}
          </p>
        )}
        <table className="w-full min-w-[820px] border-separate border-spacing-0 max-md:min-w-0">
          <thead>
            <tr>
              <th
                scope="col"
                className="border-b pr-3 pb-2.5 text-left text-xs font-medium text-muted-foreground"
              >
                {t("project")}
              </th>
              {view.days.map((day, i) => {
                const isToday = day.date === today;
                return (
                  <th
                    key={day.date}
                    scope="col"
                    aria-current={isToday ? "date" : undefined}
                    // On the right, above the numbers: 4 px of the cell + 1 px of border + 10 px of
                    // the field (visual batch 1, 16 Nov 2026).
                    className={cn(
                      "w-[76px] border-b pr-[15px] pb-2.5 pl-1 text-right",
                      onlyPhoneDay(i),
                    )}
                  >
                    <div
                      className={cn(
                        "text-xs font-medium",
                        isToday ? "text-primary" : "text-muted-foreground",
                      )}
                    >
                      {dayLabel(i)}
                    </div>
                    <div
                      className={cn(
                        "text-sm",
                        isToday
                          ? "font-semibold text-primary"
                          : day.block === "weekend"
                            ? "font-medium text-muted-foreground"
                            : "font-medium",
                      )}
                    >
                      {Number(day.date.slice(8))}
                    </div>
                  </th>
                );
              })}
              <th
                scope="col"
                className="w-16 border-b pb-2.5 pl-3 text-right text-xs font-medium text-muted-foreground"
              >
                {t("total")}
              </th>
            </tr>
          </thead>

          <tbody>
            <AnimatePresence initial={false}>
              {lines.map((line) => {
                const label = lineLabel(line.target, t);
                const removable = (weekOpen || editableDays.size > 0) && line.totalTenths === 0;
                const canRequest =
                  line.target.kind === "absence" &&
                  futureWeek &&
                  weekOpen &&
                  (line.status === "DRAFT" || line.status === "REJECTED") &&
                  line.totalTenths > 0;
                const chip =
                  line.status === "REJECTED" ||
                  (line.target.kind === "absence" && line.status !== "DRAFT")
                    ? line.status
                    : null;
                return (
                  <RevealRow key={line.id} data-status={line.status} className={cn("group")}>
                    <th scope="row" className="border-b py-2.5 pr-3 text-left font-normal">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-medium">{label.title}</div>
                          <div className="text-xs text-muted-foreground">{label.sub}</div>
                        </div>
                        {canRequest && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => requestAbsence(line)}
                            aria-label={t("requestAbsenceLabel", { name: label.title })}
                            className="h-7 shrink-0 rounded-md px-2 text-sm font-medium text-primary outline-none transition-colors duration-(--duration-fast) hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-60"
                          >
                            {t("requestAbsence")}
                          </button>
                        )}
                        {removable && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => removeLine(line)}
                            aria-label={t("removeLine", { name: label.name })}
                            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 pointer-coarse:opacity-100 outline-none transition-[opacity,background-color] duration-(--duration-fast) group-hover:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/30"
                          >
                            <X aria-hidden className="size-4" strokeWidth={1.5} />
                          </button>
                        )}
                      </div>
                      {chip && <StatusChip status={chip} />}
                      {line.status === "REJECTED" &&
                        line.rejectionNotes.map((note) => (
                          <p key={note} className="mt-1 text-xs text-destructive">
                            “{note}”
                          </p>
                        ))}
                    </th>
                    {line.cells.map((cell, i) => {
                      const day = view.days[i];
                      const key = cellKey(line.id, cell.date);
                      const name = t("cellLabel", {
                        line: label.name,
                        day: `${dayLabel(i)} ${Number(cell.date.slice(8))}`,
                      });
                      const error = errors[key];
                      return (
                        <td key={cell.date} className={cn("border-b px-1 py-2", onlyPhoneDay(i))}>
                          {cellEditable(line, day) ? (
                            <input
                              type="text"
                              inputMode="decimal"
                              autoComplete="off"
                              aria-label={name}
                              aria-invalid={Boolean(error)}
                              aria-describedby={error ? `${key}-error` : undefined}
                              title={error ? errorText(error, day) : undefined}
                              placeholder="0"
                              value={drafts[key] ?? (cell.tenths > 0 ? hours(cell.tenths) : "")}
                              onChange={(e) => onCellChange(line, i, e.target.value)}
                              onBlur={() => onCellBlur(key)}
                              className="h-9 w-full rounded-sm border border-input max-md:h-10 bg-card px-2.5 text-right font-mono text-sm font-medium tabular-nums outline-none transition-colors duration-(--duration-fast) placeholder:text-muted-foreground/60 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 aria-invalid:border-destructive aria-invalid:ring-destructive/20"
                            />
                          ) : day.block && cell.tenths === 0 ? (
                            <BlockedCell day={day} holidayNames={holidayNames} />
                          ) : (
                            <div className="flex h-9 items-center justify-end rounded-sm border border-transparent px-2.5 font-mono text-sm font-medium tabular-nums">
                              {/* Read-only: just the number, no box, to see at a glance what no
                                  longer changes and make the open days stand out (decided on 8
                                  Nov 2026). The transparent border aligns with the fields. The
                                  screen reader says the project and the day through the
                                  headers. */}
                              {cell.tenths > 0 ? hours(cell.tenths) : ""}
                            </div>
                          )}
                          {error && (
                            <span id={`${key}-error`} className="sr-only">
                              {errorText(error, day)}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="border-b py-2 pl-3 text-right font-mono text-sm font-medium tabular-nums">
                      {hours(line.totalTenths)}
                    </td>
                  </RevealRow>
                );
              })}
            </AnimatePresence>
            {lines.length === 0 && (
              <tr>
                <td colSpan={9} className="border-b py-4 text-sm text-muted-foreground">
                  {t("empty")}
                </td>
              </tr>
            )}
            <AutoRows
              view={view}
              holidayNames={holidayNames}
              hours={hours}
              dayClassName={onlyPhoneDay}
            />
          </tbody>

          <tfoot>
            <tr>
              <th scope="row" className="py-3 pr-3 text-left align-top font-semibold">
                {t("total")}
              </th>
              {view.days.map((day, i) => {
                const total = (entered.get(day.date) ?? 0) + day.autoTenths;
                const extra = overtimeTenths(day, entered.get(day.date) ?? 0, view.settings);
                return (
                  <td
                    key={day.date}
                    className={cn(
                      "px-1 py-3 pr-3.5 text-right align-top font-mono text-sm font-medium tabular-nums",
                      onlyPhoneDay(i),
                    )}
                  >
                    {day.block === "weekend" && total === 0 ? "" : hours(total)}
                    {extra > 0 && (
                      <div className="font-sans text-xs font-normal text-warning">
                        {t("overtime", { hours: hours(extra) })}
                      </div>
                    )}
                  </td>
                );
              })}
              <td className="py-3 pl-3 text-right align-top font-mono text-sm font-semibold tabular-nums">
                {hours(check.totalTenths)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-3 pb-5 max-md:px-4">
        <div className="flex items-center gap-1 max-md:w-full max-md:flex-col max-md:items-start">
          <AddLineMenu
            options={options}
            disabled={!(weekOpen || editableDays.size > 0) || busy}
            onAdd={addLine}
          />
          <span aria-hidden className="text-border max-md:hidden">
            |
          </span>
          <button
            type="button"
            data-tour="copy-week"
            disabled={!weekOpen || busy}
            onClick={copyPrevious}
            className="h-9 rounded-md px-2.5 text-sm font-medium max-md:h-10 text-muted-foreground outline-none transition-colors duration-(--duration-fast) hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-60 disabled:hover:bg-transparent"
          >
            {t("copyWeek")}
          </button>
        </div>
        <p className="flex items-center gap-2 text-sm" data-tour="week-total">
          <span
            role="status"
            data-testid="save-status"
            className="text-xs text-muted-foreground transition-opacity duration-(--duration-fast)"
          >
            {autosave.status === "saving"
              ? t("saving")
              : autosave.status === "saved"
                ? t("saved")
                : ""}
          </span>
          <span className="font-mono font-medium tabular-nums">
            {t("weekTotal", {
              total: hours(check.totalTenths),
              expected: hours(check.expectedTenths),
            })}
          </span>
          <span
            className={check.missingTenths > 0 ? "text-warning" : "text-success"}
            data-testid="week-status"
          >
            {check.missingTenths > 0
              ? t("missing", { hours: hours(check.missingTenths) })
              : t("complete")}
          </span>
        </p>
      </div>
    </section>
  );
}

function WeekArrow({
  href,
  label,
  onClick,
  icon: Icon,
}: {
  href: WeekQuery;
  label: string;
  onClick: () => void;
  icon: typeof ChevronLeft;
}) {
  return (
    <Link
      href={{ pathname: "/horas", query: href }}
      aria-label={label}
      onClick={onClick}
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-foreground max-md:size-10 outline-none transition-colors duration-(--duration-fast) hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/30"
    >
      <Icon aria-hidden className="size-[18px]" strokeWidth={1.5} />
    </Link>
  );
}

/** Status of an entry (DESIGN.md 10): chip with a coloured dot and the text. */
function StatusChip({ status }: { status: "SUBMITTED" | "APPROVED" | "REJECTED" | "DRAFT" }) {
  const t = useTranslations("Timesheet");
  if (status === "DRAFT") return null;
  const dot = { SUBMITTED: "bg-warning", APPROVED: "bg-success", REJECTED: "bg-destructive" }[
    status
  ];
  return (
    <span
      data-testid="line-status"
      className="mt-1 inline-flex items-center gap-1.5 rounded-sm bg-muted px-1.5 py-0.5 text-xs font-medium"
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", dot)} />
      {t(`chip.${status}`)}
    </span>
  );
}

function BlockedCell({
  day,
  holidayNames,
}: {
  day: GridDay;
  holidayNames: Record<IsoDate, string>;
}) {
  const t = useTranslations("Timesheet");
  const reason =
    day.block === "holiday"
      ? t("blocked.holiday", { name: holidayNames[day.date] ?? "" })
      : t(`blocked.${day.block!}`);
  return (
    <div title={reason} className="h-9 rounded-sm bg-muted">
      <span className="sr-only">{reason}</span>
    </div>
  );
}

/** Lines that fill themselves in: public holidays, approved vacation and pending vacation. */
function AutoRows({
  view,
  holidayNames,
  hours,
  dayClassName,
}: {
  view: WeekView;
  holidayNames: Record<IsoDate, string>;
  hours: (tenths: number) => string;
  /** On phones, hides the days that are not selected. */
  dayClassName: (index: number) => string | false;
}) {
  const t = useTranslations("Timesheet");
  const rows = [
    {
      key: "holiday",
      title: t("holiday"),
      sub: view.days
        .filter((d) => d.block === "holiday")
        .map((d) => holidayNames[d.date])
        .join(", "),
      days: view.days.filter((d) => d.block === "holiday"),
      counts: true,
    },
    {
      key: "vacation",
      title: t("vacation"),
      sub: t("vacationApproved"),
      days: view.days.filter((d) => d.block === "vacation"),
      counts: true,
    },
    {
      key: "vacationPending",
      title: t("vacation"),
      sub: t("vacationPending"),
      days: view.days.filter((d) => d.block === "vacationPending"),
      counts: false,
    },
  ].filter((row) => row.days.length > 0);

  return rows.map((row) => {
    const dates = new Set(row.days.map((d) => d.date));
    const total = row.days.reduce((sum, d) => sum + d.autoTenths, 0);
    return (
      <tr key={row.key} data-auto={row.key}>
        <th scope="row" className="border-b py-2.5 pr-3 text-left font-normal">
          <div className="font-medium">{row.title}</div>
          <div className="text-xs text-muted-foreground">{row.sub}</div>
        </th>
        {view.days.map((day, i) => (
          <td key={day.date} className={cn("border-b px-1 py-2", dayClassName(i))}>
            {dates.has(day.date) && (
              <div
                className={cn(
                  "flex h-9 items-center justify-end rounded-sm bg-muted px-2.5 font-mono text-sm font-medium tabular-nums",
                  !row.counts && "text-muted-foreground",
                )}
              >
                {hours(row.counts ? day.autoTenths : day.expectedTenths)}
              </div>
            )}
          </td>
        ))}
        <td className="border-b py-2 pl-3 text-right font-mono text-sm font-medium tabular-nums">
          {row.counts ? hours(total) : ""}
        </td>
      </tr>
    );
  });
}
