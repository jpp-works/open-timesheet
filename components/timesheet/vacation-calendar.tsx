"use client";

import { useState, useTransition } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { SubmitButton } from "@/components/auth/auth-card";
import { showToast } from "@/components/shell/toaster";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Link, useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { isoDate, isWorkday, yearOf, type IsoDate } from "@/lib/dates";
import { formatDayRange } from "@/lib/format/dates";
import { intlLocale } from "@/lib/format/locale";
import { cn } from "@/lib/utils";
import {
  requestVacationAction,
  requestVacationUnlockAction,
  withdrawVacationAction,
} from "@/server/actions/vacation";
import type { VacationBalance } from "@/lib/calc";

// Yearly vacation calendar (Main.dc.html): the 12 months, approved and pending vacation, the dots
// for colleagues on vacation, the balance and the request for new days. Only working days from
// today on can be chosen; it does not allow requests above the balance. Same flow as hours: a
// pending day selects the whole request, to withdraw it; approved days (past ones too, from the
// current year on) are selected to request an unlock, with a reason. The modes do not mix.

export type VacationCalendarData = {
  year: number;
  balance: VacationBalance;
  approved: IsoDate[];
  pending: IsoDate[];
  pendingRequests: { id: string; dates: IsoDate[] }[];
  unlockRequested: IsoDate[];
  /** Public holidays and company days, with the name already translated. */
  holidays: Record<IsoDate, string>;
  colleagues: Record<IsoDate, string[]>;
};

type Mode = "request" | "withdraw" | "unlock";

export function VacationCalendar({
  data,
  today,
  week,
  unlocksDirectly,
}: {
  data: VacationCalendarData;
  today: IsoDate;
  /** Week open in the grid, so that the year arrows do not lose it. */
  week: string;
  /** The admin unlocks their own vacation without a request (as with hours). */
  unlocksDirectly: boolean;
}) {
  const t = useTranslations("Timesheet.calendar");
  const locale = useLocale() as AppLocale;
  const router = useRouter();
  const [selected, setSelected] = useState<ReadonlySet<IsoDate>>(new Set());
  const [mode, setMode] = useState<Mode>("request");
  const [reason, setReason] = useState("");
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();
  // On phones the months already past stay collapsed: the whole year is many screens long.
  const pastMonths = today.slice(0, 4) === String(data.year) ? Number(today.slice(5, 7)) - 1 : 0;
  const [showPast, setShowPast] = useState(false);

  const approved = new Set(data.approved);
  const requested = new Set(data.pending);
  const unlockRequested = new Set(data.unlockRequested);
  // Unlock only from the current year on (decided on 14 Nov 2026).
  const unlockable = data.year >= yearOf(today);
  const blocked = new Set(Object.keys(data.holidays));
  const available = data.balance.availableDays;
  const count = selected.size;
  const exceeds = mode === "request" && count > available;
  const list = new Intl.ListFormat(intlLocale[locale], { type: "conjunction" });
  const shortDate = (date: IsoDate) => formatDayRange(date, date, locale, { and: "", to: "" });

  const overlapping =
    mode === "request"
      ? [...new Set([...selected].sort().flatMap((date) => data.colleagues[date] ?? []))]
      : [];

  const toggle = (date: IsoDate) => {
    setSent(false);
    const kind: Mode = requested.has(date) ? "withdraw" : approved.has(date) ? "unlock" : "request";
    if (kind === "withdraw") {
      // The whole request; another click on the same request releases it.
      const request = data.pendingRequests.find((r) => r.dates.includes(date));
      const same = mode === "withdraw" && selected.has(date);
      setMode("withdraw");
      setSelected(new Set(same || !request ? [] : request.dates));
      return;
    }
    if (kind !== mode) {
      setMode(kind);
      setReason("");
      setSelected(new Set([date]));
      return;
    }
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  };

  const clear = () => {
    setSelected(new Set());
    setMode("request");
    setReason("");
  };

  const withdraw = () =>
    startTransition(async () => {
      const request = data.pendingRequests.find((r) => r.dates.some((d) => selected.has(d)));
      const result = request
        ? await withdrawVacationAction({ requestId: request.id }).catch(() => null)
        : null;
      if (!result?.ok) {
        const code = result && !result.ok ? result.error : "generic";
        showToast("error", t("withdraw.errorTitle"), t(`withdraw.errors.${code}`));
        clear();
        router.refresh();
        return;
      }
      clear();
      showToast(
        "info",
        t("withdraw.toast.title"),
        t("withdraw.toast.description", { count: result.days }),
      );
      router.refresh();
    });

  const unlock = () =>
    startTransition(async () => {
      const result = await requestVacationUnlockAction({
        dates: [...selected].sort(),
        reason,
      }).catch(() => null);
      if (!result?.ok) {
        const code = result && !result.ok ? result.error : "generic";
        showToast("error", t("unlock.errorTitle"), t(`unlock.errors.${code}`));
        if (code === "notApproved" || code === "alreadyRequested") {
          clear();
          router.refresh();
        }
        return;
      }
      clear();
      const toast = result.approved ? "unlock.unlockedToast" : "unlock.sentToast";
      showToast("success", t(`${toast}.title`), t(`${toast}.description`, { count: result.days }));
      router.refresh();
    });

  const submit = () =>
    startTransition(async () => {
      const result = await requestVacationAction({ dates: [...selected].sort() }).catch(() => null);
      if (!result?.ok) {
        showToast(
          "error",
          t("errorTitle"),
          t(`errors.${result && !result.ok ? result.error : "generic"}`),
        );
        return;
      }
      clear();
      setSent(true);
      if (result.approved) {
        showToast(
          "success",
          t("approvedToast.title"),
          t("approvedToast.description", { count: result.days }),
        );
      } else {
        showToast("success", t("sent.title"), t("sent.description", { count: result.days }));
      }
      router.refresh();
    });

  const monthName = (month: number) => {
    const name = new Intl.DateTimeFormat(intlLocale[locale], {
      month: "long",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(data.year, month, 1)));
    return name.charAt(0).toLocaleUpperCase() + name.slice(1);
  };
  // Day initials, Monday to Sunday (5 Jan 2026 is a Monday).
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(intlLocale[locale], { weekday: "narrow", timeZone: "UTC" }).format(
      new Date(Date.UTC(2026, 0, 5 + i)),
    ),
  );

  return (
    <section
      aria-labelledby="vacation-title"
      data-tour="vacation-calendar"
      className="min-w-0 rounded-lg border bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5 max-md:px-4">
        <div className="flex items-center gap-2">
          <YearArrow year={data.year - 1} week={week} label={t("prevYear")} icon={ChevronLeft} />
          <div>
            <h2 id="vacation-title" className="text-lg font-semibold">
              {t("title", { year: data.year })}
            </h2>
            <p className="text-xs text-muted-foreground" data-testid="vacation-balance">
              {t("balance", { available, pending: data.balance.pendingDays })}
            </p>
          </div>
          <YearArrow year={data.year + 1} week={week} label={t("nextYear")} icon={ChevronRight} />
        </div>
        <ul aria-label={t("legend")} className="flex flex-wrap gap-4 text-xs text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="size-3 rounded-[3px] bg-primary" />
            {t("approved")}
          </li>
          <li className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-3 rounded-[3px] ring-[1.5px] ring-warning ring-inset"
            />
            {t("pending")}
          </li>
          <li className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-3 rounded-[3px] bg-primary ring-[1.5px] ring-warning ring-inset"
            />
            {t("unlockRequested")}
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="mx-[3px] size-1.5 rounded-full bg-muted-foreground" />
            {t("colleagues")}
          </li>
        </ul>
      </div>

      {pastMonths > 0 && !showPast && (
        <div className="px-4 pb-4 md:hidden">
          <Button type="button" variant="outline" onClick={() => setShowPast(true)}>
            {t("showPast")}
          </Button>
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(184px,1fr))] gap-6 px-6 pb-6 max-md:px-4">
        {Array.from({ length: 12 }, (_, month) => {
          const first = isoDate(data.year, month + 1, 1);
          const offset = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
          const length = new Date(Date.UTC(data.year, month + 1, 0)).getUTCDate();
          return (
            <div key={month} className={cn(month < pastMonths && !showPast && "max-md:hidden")}>
              <h3 className="mb-2 text-xs font-semibold">{monthName(month)}</h3>
              <div
                aria-hidden
                className="mb-0.5 grid grid-cols-7 gap-0.5 text-center text-xs text-muted-foreground"
              >
                {weekdays.map((w, i) => (
                  <span key={i}>{w}</span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-0.5">
                {Array.from({ length: offset }, (_, i) => (
                  <span key={`blank-${i}`} aria-hidden />
                ))}
                {Array.from({ length }, (_, i) => {
                  const date = isoDate(data.year, month + 1, i + 1);
                  const holiday = data.holidays[date];
                  const isApproved = approved.has(date);
                  const isPending = requested.has(date);
                  const isUnlockRequested = unlockRequested.has(date);
                  const isSelected = selected.has(date);
                  const isToday = date === today;
                  const workday = isWorkday(date, blocked);
                  const colleagues = data.colleagues[date] ?? [];
                  // Pending: gets withdrawn. Approved: an unlock is requested (if not requested
                  // yet). Free: only from today on.
                  const disabled =
                    !workday ||
                    (isApproved ? !unlockable || isUnlockRequested : !isPending && date < today);
                  const titles = [
                    holiday
                      ? t("dayTitle.holiday", { name: holiday })
                      : isUnlockRequested
                        ? t("dayTitle.unlockRequested")
                        : isSelected && isApproved
                          ? t("dayTitle.selectedUnlock")
                          : isSelected && isPending
                            ? t("dayTitle.selectedWithdraw")
                            : isApproved
                              ? t("dayTitle.approved")
                              : isPending
                                ? t("dayTitle.pending")
                                : isSelected
                                  ? t("dayTitle.selected")
                                  : null,
                    colleagues.length > 0
                      ? t("dayTitle.colleagues", { names: list.format(colleagues) })
                      : null,
                  ].filter(Boolean);
                  const title = titles.join(" · ");
                  return (
                    <button
                      key={date}
                      type="button"
                      data-date={date}
                      disabled={disabled}
                      aria-pressed={workday && !disabled ? isSelected : undefined}
                      aria-label={[shortDate(date), ...titles].join(", ")}
                      title={title || undefined}
                      onClick={() => toggle(date)}
                      className={cn(
                        "relative h-[26px] rounded-sm text-xs leading-[26px] max-md:h-10 max-md:text-sm max-md:leading-10 tabular-nums outline-none transition-colors duration-(--duration-fast) focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-default",
                        isToday ? "font-semibold" : "font-medium",
                        holiday
                          ? "text-muted-foreground line-through"
                          : isSelected
                            ? "bg-status-tint text-primary ring-2 ring-primary ring-inset"
                            : isUnlockRequested
                              ? "bg-primary text-primary-foreground ring-[1.5px] ring-warning ring-inset"
                              : isApproved
                                ? "bg-primary text-primary-foreground"
                                : isPending
                                  ? "bg-card text-warning ring-[1.5px] ring-warning ring-inset"
                                  : // Past days can no longer be chosen either: faded colour, like
                                    // the weekend (decided on 8 Nov 2026).
                                    !workday || date < today
                                    ? "text-muted-foreground"
                                    : cn(
                                        !disabled && "hover:bg-accent",
                                        isToday && "ring-[1.5px] ring-foreground ring-inset",
                                      ),
                      )}
                    >
                      {i + 1}
                      {colleagues.length > 0 && (
                        <span
                          aria-hidden
                          data-testid="colleague-dot"
                          className={cn(
                            "absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full",
                            isApproved ? "bg-primary-foreground" : "bg-muted-foreground",
                          )}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {mode === "unlock" && count > 0 && (
        <div className="flex flex-col gap-1.5 border-t px-6 pt-4 max-md:px-4">
          <Label htmlFor="vacation-unlock-reason">
            {t("unlock.reasonLabel")}{" "}
            <span className="font-normal text-muted-foreground">
              {unlocksDirectly ? t("unlock.reasonHintAdmin") : t("unlock.reasonHint")}
            </span>
          </Label>
          <Textarea
            id="vacation-unlock-reason"
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="min-h-16"
          />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t px-6 py-4 max-md:px-4">
        <div className="flex flex-col gap-0.5 text-sm" role="status">
          <p
            className={
              count > 0 ? "text-foreground" : sent ? "text-success" : "text-muted-foreground"
            }
            data-testid="vacation-selection"
          >
            {count > 0
              ? mode === "withdraw"
                ? t("withdraw.selection", { count })
                : mode === "unlock"
                  ? t("unlock.selection", { count })
                  : t("selection.count", { count }) + (exceeds ? t("selection.exceeds") : "")
              : sent
                ? t("selection.sent")
                : t("selection.none")}
          </p>
          {count === 0 && !sent && (requested.size > 0 || (approved.size > 0 && unlockable)) && (
            <p className="text-xs text-muted-foreground">{t("selection.manageHint")}</p>
          )}
          {overlapping.length > 0 && (
            <p className="text-xs text-warning">
              {t("overlap", { names: list.format(overlapping) })}
            </p>
          )}
        </div>
        {mode === "withdraw" && count > 0 ? (
          <SubmitButton
            type="button"
            variant="outline"
            onClick={withdraw}
            pending={pending}
            pendingLabel={t("withdraw.submitting")}
            className="h-10 w-auto px-5"
          >
            {t("withdraw.submit")}
          </SubmitButton>
        ) : mode === "unlock" && count > 0 ? (
          <SubmitButton
            type="button"
            onClick={unlock}
            pending={pending}
            pendingLabel={t("unlock.submitting")}
            disabled={reason.trim().length === 0}
            className="h-10 w-auto px-5"
          >
            {unlocksDirectly ? t("unlock.submitAdmin") : t("unlock.submit")}
          </SubmitButton>
        ) : (
          <SubmitButton
            type="button"
            data-tour="submit-vacation"
            onClick={submit}
            pending={pending}
            pendingLabel={t("submitting")}
            disabled={count === 0 || exceeds}
            className="h-10 w-auto px-5"
          >
            {t("submit")}
          </SubmitButton>
        )}
      </div>
    </section>
  );
}

function YearArrow({
  year,
  week,
  label,
  icon: Icon,
}: {
  year: number;
  week: string;
  label: string;
  icon: typeof ChevronLeft;
}) {
  return (
    <Link
      href={{ pathname: "/horas", query: { semana: week, ano: String(year) } }}
      aria-label={label}
      scroll={false}
      className="inline-flex size-9 shrink-0 items-center max-md:size-10 justify-center rounded-md text-foreground outline-none transition-colors duration-(--duration-fast) hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/30"
    >
      <Icon aria-hidden className="size-[18px]" strokeWidth={1.5} />
    </Link>
  );
}
