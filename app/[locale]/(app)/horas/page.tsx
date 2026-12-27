import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import {
  VacationCalendar,
  type VacationCalendarData,
} from "@/components/timesheet/vacation-calendar";
import { VacationCalendarSkeleton } from "@/components/timesheet/vacation-calendar-skeleton";
import { WeekGrid, type WeekQuery } from "@/components/timesheet/week-grid";
import { WeekGridSkeleton } from "@/components/timesheet/week-grid-skeleton";
import { ClientMessages } from "@/i18n/client-messages";
import {
  addDays,
  mondayOf,
  parseWeekParam,
  weekParam,
  yearOf,
  type CalendarDay,
  type IsoDate,
} from "@/lib/dates";
import { requireMember } from "@/server/auth/guards";
import { forCompany } from "@/server/data/db";
import { loadLineOptions, loadWeek } from "@/server/data/timesheet";
import { loadVacationYear } from "@/server/data/vacation";
import { appToday } from "@/server/today";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shell.nav");
  return { title: t("hours") };
}

type Props = PageProps<"/[locale]/horas">;
type SearchParams = Awaited<Props["searchParams"]>;

// Hours and vacation (Main.dc.html): the week grid (?semana=2026-W49; defaults to the current one)
// and, below it, the year's vacation calendar (?ano=2027; defaults to the current one). Each loads
// in its own area, with its own skeleton.

const param = (value: SearchParams[string]) => (typeof value === "string" ? value : null);

function weekOf(params: SearchParams, today: IsoDate) {
  return parseWeekParam(param(params.semana)) ?? mondayOf(today);
}

function yearOfParams(params: SearchParams, today: IsoDate) {
  const year = Number(param(params.ano));
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : yearOf(today);
}

async function holidayNamer() {
  const t = await getTranslations("Holidays");
  return (day: CalendarDay) => (day.key ? t(day.key) : (day.name ?? ""));
}

async function Week({ searchParams }: { searchParams: Props["searchParams"] }) {
  const ctx = await requireMember("timesheet.own");
  const params = await searchParams;
  const today = appToday();
  const monday = weekOf(params, today);
  const year = param(params.ano);

  const db = forCompany(ctx.companyId);
  const [view, name] = await Promise.all([loadWeek(db, ctx.memberId, monday), holidayNamer()]);
  const options = await loadLineOptions(
    db,
    ctx.memberId,
    view.lines.map((l) => l.target),
  );
  const holidayNames: Record<IsoDate, string> = Object.fromEntries(
    view.days.flatMap((d) => (d.holiday ? [[d.date, name(d.holiday)]] : [])),
  );
  const query = (date: IsoDate): WeekQuery => ({
    semana: weekParam(date),
    ...(year && { ano: year }),
  });

  return (
    <WeekGrid
      view={view}
      options={options}
      today={today}
      holidayNames={holidayNames}
      prevWeek={query(addDays(monday, -7))}
      nextWeek={query(addDays(monday, 7))}
    />
  );
}

async function Vacation({ searchParams }: { searchParams: Props["searchParams"] }) {
  const ctx = await requireMember("timesheet.own");
  const params = await searchParams;
  const today = appToday();
  const [year, name] = await Promise.all([
    loadVacationYear(forCompany(ctx.companyId), ctx.memberId, yearOfParams(params, today)),
    holidayNamer(),
  ]);
  const data: VacationCalendarData = {
    ...year,
    holidays: Object.fromEntries(year.holidays.map((h) => [h.date, name(h)])),
  };
  return (
    <VacationCalendar
      key={data.year}
      data={data}
      today={today}
      week={weekParam(weekOf(params, today))}
      unlocksDirectly={ctx.role === "ADMIN"}
    />
  );
}

export default function HoursPage({ searchParams }: Props) {
  return (
    <ClientMessages namespaces={["Timesheet", "Toasts"]}>
      <Suspense fallback={<WeekGridSkeleton />}>
        <Week searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<VacationCalendarSkeleton />}>
        <Vacation searchParams={searchParams} />
      </Suspense>
    </ClientMessages>
  );
}
