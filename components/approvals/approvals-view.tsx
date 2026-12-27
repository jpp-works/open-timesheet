"use client";

import { Fragment, useState, useTransition } from "react";
import { Clock, TriangleAlert } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { SubmitButton } from "@/components/auth/auth-card";
import { Reveal } from "@/components/common/reveal";
import { showToast } from "@/components/shell/toaster";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { addDays, isoWeek, isoWeekday, type IsoDate } from "@/lib/dates";
import { formatDayRange, formatWeekRangeShort } from "@/lib/format/dates";
import { formatHours } from "@/lib/format/hours";
import { initials } from "@/lib/format/initials";
import { intlLocale } from "@/lib/format/locale";
import { firstName } from "@/lib/flash";
import { cn } from "@/lib/utils";
import {
  approveAbsenceAction,
  approveUnlockAction,
  approveVacationUnlockAction,
  approveWeekAction,
  rejectAbsenceAction,
  rejectLineAction,
  rejectUnlockAction,
  rejectVacationUnlockAction,
} from "@/server/actions/approvals";
import type {
  AbsenceItem,
  ApprovalLine,
  UnlockItem,
  VacationUnlockItem,
  WeekSubmission,
} from "@/server/data/approvals";
import { RequestCard } from "./request-card";

// Approvals (Aprovacoes.dc.html): tabs Hours, Unlocks, and Vacation and absences (this one for the
// admin only), with counters; cards from oldest to newest.

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
type Tab = "hours" | "unlocks" | "absences";

export type HourCard = WeekSubmission & { ageDays: number };
export type UnlockCard = UnlockItem & { when: string };
export type VacationUnlockCard = VacationUnlockItem & { when: string };

export function ApprovalsView({
  role,
  hours,
  unlocks,
  absences,
  vacationUnlocks,
}: {
  role: "PM" | "ADMIN";
  hours: HourCard[];
  unlocks: UnlockCard[];
  absences: AbsenceItem[];
  /** Vacation unlocks: in the Vacation and absences tab (decided on 14 Nov 2026). */
  vacationUnlocks: VacationUnlockCard[];
}) {
  const t = useTranslations("Approvals");
  const locale = useLocale() as AppLocale;
  const [tab, setTab] = useState<Tab>("hours");
  // Weeks already handled here (they leave at once, before the server answers the refresh).
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const openHours = hours.filter((card) => !done.has(card.weekId));
  const openUnlocks = unlocks.filter((item) => !done.has(item.id));
  // Vacation, absences and vacation unlocks together, oldest first.
  const openAbsences = [
    ...absences.map((item) => ({ kind: "absence" as const, item })),
    ...vacationUnlocks.map((item) => ({ kind: "vacationUnlock" as const, item })),
  ]
    .filter(({ item }) => !done.has(item.id))
    .sort((a, b) => a.item.submittedAt.getTime() - b.item.submittedAt.getTime());
  const markDone = (id: string) => setDone((current) => new Set([...current, id]));
  /** The server refused: the card comes back (decisions are optimistic, DESIGN.md 9.4). */
  const unmark = (id: string) =>
    setDone((current) => new Set([...current].filter((done) => done !== id)));
  const admin = role === "ADMIN";
  const tabs: { key: Tab; count: number }[] = [
    { key: "hours", count: openHours.length },
    { key: "unlocks", count: openUnlocks.length },
    ...(admin ? [{ key: "absences" as const, count: openAbsences.length }] : []),
  ];
  const total = tabs.reduce((sum, item) => sum + item.count, 0);
  const period = (from: IsoDate, to: IsoDate) =>
    formatDayRange(from, to, locale, { and: t("range.and"), to: t("range.to") });

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="text-muted-foreground" data-testid="approvals-subtitle">
            {total === 0 ? t("allDone") : t("subtitle", { count: total })}
          </p>
        </div>
        <div
          role="tablist"
          aria-label={t("tabsLabel")}
          data-tour="approvals-tabs"
          className="inline-flex flex-wrap gap-1 rounded-lg bg-secondary p-1"
        >
          {tabs.map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                id={`tab-${item.key}`}
                aria-selected={active}
                aria-controls={`panel-${item.key}`}
                onClick={() => setTab(item.key)}
                className={cn(
                  "inline-flex h-[34px] max-md:h-10 items-center gap-2 rounded-md px-3 text-sm outline-none transition-colors duration-(--duration-fast) focus-visible:ring-3 focus-visible:ring-ring/30",
                  active ? "bg-card font-semibold" : "font-medium hover:bg-card/60",
                )}
              >
                {t(`tabs.${item.key}`)}
                <span
                  className={cn(
                    "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs tabular-nums",
                    item.count > 0
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Switching tabs: cross-fade in `base` (DESIGN.md 9.2). */}
      <div
        key={tab}
        role="tabpanel"
        id={`panel-${tab}`}
        aria-labelledby={`tab-${tab}`}
        className="flex animate-in flex-col gap-4 duration-(--duration-base) ease-out fade-in-0"
      >
        {tab === "hours" && (
          <>
            {/* Admin only: the PM's sentence was removed (visual batch 1, 16 Nov 2026). */}
            {admin && <p className="text-xs text-muted-foreground">{t("scope.admin")}</p>}
            {openHours.length === 0 && <Empty text={t("empty.hours")} />}
            <AnimatePresence initial={false}>
              {openHours.map((card) => (
                <Reveal key={card.weekId}>
                  <HourCardView
                    card={card}
                    admin={admin}
                    locale={locale}
                    onDone={() => markDone(card.weekId)}
                    onUndo={() => unmark(card.weekId)}
                  />
                </Reveal>
              ))}
            </AnimatePresence>
          </>
        )}

        {tab === "unlocks" && (
          <>
            {openUnlocks.length === 0 && <Empty text={t("empty.unlocks")} />}
            <AnimatePresence initial={false}>
              {openUnlocks.map((item) => {
                const when = period(item.from, item.to);
                return (
                  <Reveal key={item.id}>
                    <RequestCard
                      name={item.name}
                      title={t("unlock.title", { name: item.name, period: when })}
                      approveLabel={t("decide.unlockApprove")}
                      approvingLabel={t("decide.unlocking")}
                      approve={() => approveUnlockAction({ id: item.id })}
                      reject={(note) => rejectUnlockAction({ id: item.id, note })}
                      approvedToast={{
                        title: t("decide.unlocked.title"),
                        description: t("decide.unlocked.description", {
                          name: item.name,
                          period: when,
                        }),
                      }}
                      onDone={() => markDone(item.id)}
                      onUndo={() => unmark(item.id)}
                    >
                      <div className="text-xs text-muted-foreground">
                        {t("unlock.detail", {
                          week: isoWeek(item.monday).week,
                          project: item.projectName,
                          when: item.when,
                        })}
                      </div>
                      <div className="mt-1 text-xs">“{item.reason}”</div>
                    </RequestCard>
                  </Reveal>
                );
              })}
            </AnimatePresence>
          </>
        )}

        {tab === "absences" && (
          <>
            {openAbsences.length === 0 && <Empty text={t("empty.absences")} />}
            <AnimatePresence initial={false}>
              {openAbsences.map((entry) => {
                if (entry.kind === "vacationUnlock") {
                  const item = entry.item;
                  const when = period(item.from, item.to);
                  return (
                    <Reveal key={item.id}>
                      <RequestCard
                        name={item.name}
                        title={t("vacationUnlock.title", { name: item.name })}
                        approveLabel={t("decide.unlockApprove")}
                        approvingLabel={t("decide.unlocking")}
                        approve={() => approveVacationUnlockAction({ id: item.id })}
                        reject={(note) => rejectVacationUnlockAction({ id: item.id, note })}
                        approvedToast={{
                          title: t("decide.vacationUnlocked.title"),
                          description: t("decide.vacationUnlocked.description", {
                            name: item.name,
                            period: when,
                          }),
                        }}
                        onDone={() => markDone(item.id)}
                        onUndo={() => unmark(item.id)}
                      >
                        <div className="text-xs text-muted-foreground">
                          {t("vacationUnlock.detail", {
                            period: when,
                            days: item.dates.length,
                            when: item.when,
                          })}
                        </div>
                        <div className="mt-1 text-xs">“{item.reason}”</div>
                      </RequestCard>
                    </Reveal>
                  );
                }
                const item = entry.item;
                const type = item.vacation ? t("absence.vacation") : item.typeName;
                const title = t("absence.title", { name: item.name, type });
                const when = period(item.from, item.to);
                return (
                  <Reveal key={item.id}>
                    <RequestCard
                      name={item.name}
                      title={title}
                      approveLabel={t("decide.absenceApprove")}
                      approvingLabel={t("decide.approving")}
                      approve={() => approveAbsenceAction({ id: item.id })}
                      reject={(note) => rejectAbsenceAction({ id: item.id, note })}
                      approvedToast={{
                        title: t("decide.absenceApproved.title"),
                        description: t("decide.absenceApproved.description", {
                          title,
                          period: when,
                        }),
                      }}
                      onDone={() => markDone(item.id)}
                      onUndo={() => unmark(item.id)}
                    >
                      <div className="text-xs text-muted-foreground">
                        {item.vacation
                          ? t("absence.vacationDetail", {
                              period: when,
                              days: item.days,
                              balance: item.balanceAfter ?? 0,
                            })
                          : t("absence.detail", { period: when, days: item.days })}
                      </div>
                      {item.overlap.length > 0 && (
                        <div className="mt-1 flex items-center gap-1.5 text-xs text-warning">
                          <TriangleAlert aria-hidden className="size-3.5" strokeWidth={1.5} />
                          {t("absence.overlap", {
                            names: new Intl.ListFormat(intlLocale[locale], {
                              type: "conjunction",
                            }).format(item.overlap),
                          })}
                        </div>
                      )}
                    </RequestCard>
                  </Reveal>
                );
              })}
            </AnimatePresence>
          </>
        )}
      </div>
    </>
  );
}

function HourCardView({
  card,
  admin,
  locale,
  onDone,
  onUndo,
}: {
  card: HourCard;
  admin: boolean;
  locale: AppLocale;
  /** The week no longer has lines for this person to decide. */
  onDone: () => void;
  onUndo: () => void;
}) {
  const t = useTranslations("Approvals");
  const router = useRouter();
  const hours = (tenths: number) => formatHours(tenths, locale);
  const [rejected, setRejected] = useState<ReadonlySet<string>>(new Set());
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();
  const first = firstName(card.name);
  const dayLabel = (date: IsoDate) =>
    `${t(`weekdays.${WEEKDAYS[isoWeekday(date) - 1]}`)} ${Number(date.slice(8))}`;
  const weekNumber = isoWeek(card.monday).week;
  const week = t("week", {
    week: weekNumber,
    range: formatWeekRangeShort(card.monday, addDays(card.monday, 6), locale),
  });
  const label = card.pmHours ? `${week} · ${t("pmHours")}` : week;
  const status = (line: ApprovalLine) => (rejected.has(line.lineId) ? "REJECTED" : line.status);
  const open = card.lines.filter((l) => status(l) === "SUBMITTED");
  const rejectedCount = card.lines.length - open.length;
  const total = open.reduce((sum, l) => sum + l.totalTenths, 0);

  const fail = (error: string) => {
    showToast(
      "error",
      t("decide.errorTitle"),
      error === "notFound" ? t("decide.errorNotFound") : t("decide.errorGeneric"),
    );
    // Someone else decided first: shows the current state right away.
    if (error === "notFound") router.refresh();
  };

  // Optimistic (DESIGN.md 9.4): the line becomes rejected and the card leaves at once; if the
  // server refuses, they come back and the error shows.
  const reject = (line: ApprovalLine) => {
    const last = open.length === 1;
    const text = note;
    setRejecting(null);
    setNote("");
    setRejected((current) => new Set([...current, line.lineId]));
    if (last) onDone();
    startTransition(async () => {
      const result = await rejectLineAction({
        weekId: card.weekId,
        lineId: line.lineId,
        note: text,
      }).catch(() => null);
      if (!result?.ok) {
        setRejected((current) => new Set([...current].filter((id) => id !== line.lineId)));
        if (last) onUndo();
        return fail(result?.error ?? "generic");
      }
      showToast("warning", t("decide.lineRejected"), t("decide.lineRejectedDesc", { name: first }));
      router.refresh();
    });
  };

  const approve = () => {
    onDone();
    startTransition(async () => {
      const result = await approveWeekAction({ weekId: card.weekId }).catch(() => null);
      if (!result?.ok) {
        onUndo();
        return fail(result?.error ?? "generic");
      }
      showToast(
        "success",
        rejectedCount > 0 ? t("decide.linesApproved") : t("decide.weekApproved"),
        t("decide.approvedDesc", { week: weekNumber, name: card.name }),
      );
      router.refresh();
    });
  };

  return (
    <section
      aria-label={`${card.name}, ${week}`}
      className="rounded-lg border bg-card"
      data-tour="approvals"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 max-md:px-4">
        <div className="flex items-center gap-3">
          <Initials name={card.name} />
          <div>
            <div className="font-semibold">{card.name}</div>
            <div className="text-xs text-muted-foreground">{label}</div>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <span
            data-testid="submission-age"
            className={cn(
              "inline-flex items-center gap-1.5 text-xs",
              card.ageDays >= 5 ? "text-warning" : "text-muted-foreground",
            )}
          >
            <Clock aria-hidden className="size-3.5" strokeWidth={1.5} />
            {card.ageDays === 0 ? t("age.today") : t("age.days", { days: card.ageDays })}
          </span>
          <span className="font-mono text-sm font-semibold tabular-nums">{hours(total)} h</span>
        </div>
      </div>
      <div className="relative overflow-x-auto">
        <table
          data-stack="days"
          style={{ "--days": card.days.length } as React.CSSProperties}
          className="w-full min-w-[760px] border-collapse"
        >
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="pt-2.5 pr-3 pb-2 pl-5 text-left font-medium">
                {t("projectAndPhase")}
              </th>
              {card.days.map((date) => (
                <th
                  key={date}
                  scope="col"
                  className="w-16 px-3 pt-2.5 pb-2 text-right font-medium whitespace-nowrap"
                >
                  {dayLabel(date)}
                </th>
              ))}
              <th
                scope="col"
                className="w-16 px-3 pt-2.5 pb-2 text-right font-medium whitespace-nowrap"
              >
                {t("total")}
              </th>
              <th scope="col" className="w-[120px] pt-2.5 pr-5 pb-2 pl-3">
                <span className="sr-only">{t("actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {card.lines.map((line) => {
              const isRejected = status(line) === "REJECTED";
              const noteId = `note-${line.lineId}`;
              return (
                <Fragment key={line.lineId}>
                  <tr className={cn(isRejected && "bg-muted")}>
                    <th scope="row" className="border-t py-2.5 pr-3 pl-5 text-left font-normal">
                      <div className="font-medium">{line.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {line.kind === "internal" ? t("internal") : line.sub}
                      </div>
                    </th>
                    {line.cells.map((cell) => (
                      <td
                        key={cell.date}
                        data-label={dayLabel(cell.date)}
                        className={cn(
                          "border-t px-3 py-2.5 text-right font-mono text-sm font-medium tabular-nums",
                          cell.tenths === null && "text-muted-foreground",
                        )}
                      >
                        {cell.tenths === null ? "—" : hours(cell.tenths)}
                      </td>
                    ))}
                    <td
                      data-label={t("total")}
                      data-total
                      className="border-t px-3 py-2.5 text-right font-mono text-sm font-semibold tabular-nums"
                    >
                      {hours(line.totalTenths)}
                    </td>
                    <td className="border-t py-2.5 pr-5 pl-3 text-right">
                      {isRejected ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-destructive">
                          <span aria-hidden className="size-2 rounded-full bg-destructive" />
                          {t("rejected")}
                        </span>
                      ) : (
                        rejecting !== line.lineId && (
                          <Button
                            type="button"
                            variant="outline"
                            className="h-8 px-2.5 text-xs"
                            disabled={pending}
                            aria-label={t("decide.rejectLabel", { line: line.title })}
                            onClick={() => {
                              setRejecting(line.lineId);
                              setNote("");
                            }}
                          >
                            {t("decide.reject")}
                          </Button>
                        )
                      )}
                    </td>
                  </tr>
                  {rejecting === line.lineId && (
                    <tr>
                      <td colSpan={card.days.length + 3} className="px-5 pb-3">
                        <div className="flex flex-col gap-2 rounded-md border bg-background p-3">
                          <label htmlFor={noteId} className="text-sm font-medium">
                            {t("decide.reasonLabel")}{" "}
                            <span className="font-normal text-muted-foreground">
                              {t("decide.reasonHint", { name: first })}
                            </span>
                          </label>
                          <Textarea
                            id={noteId}
                            rows={2}
                            autoFocus
                            value={note}
                            placeholder={t("decide.reasonPlaceholder")}
                            onChange={(e) => setNote(e.target.value)}
                            className="min-h-16"
                          />
                          <div className="flex justify-end gap-2">
                            <Button
                              type="button"
                              variant="ghost"
                              className="h-9 px-3.5"
                              onClick={() => setRejecting(null)}
                            >
                              {t("decide.cancel")}
                            </Button>
                            <Button
                              type="button"
                              className="h-9 bg-destructive px-3.5 text-card hover:bg-destructive/90"
                              disabled={note.trim().length === 0 || pending}
                              onClick={() => reject(line)}
                            >
                              {pending ? t("decide.rejecting") : t("decide.confirmReject")}
                            </Button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5 max-md:px-4">
        <span className="text-xs text-muted-foreground">
          {rejectedCount > 0
            ? t("decide.footnoteRejected", { count: rejectedCount })
            : card.pmHours
              ? t("footnote.pmHours")
              : admin
                ? t("footnote.admin")
                : t("footnote.pm")}
        </span>
        <SubmitButton
          type="button"
          onClick={approve}
          pending={pending && rejecting === null}
          pendingLabel={t("decide.approving")}
          disabled={open.length === 0 || pending}
          className="h-10 w-auto px-4.5"
        >
          {rejectedCount > 0
            ? t("decide.approveRest", { count: open.length })
            : t("decide.approveWeek")}
        </SubmitButton>
      </div>
    </section>
  );
}

function Initials({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground"
    >
      {initials(name)}
    </span>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-lg border bg-card px-6 py-12 text-center text-muted-foreground">
      {text}
    </div>
  );
}
