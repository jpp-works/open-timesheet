import type { AppLocale } from "@/i18n/routing";
import type { IsoDate } from "@/lib/dates";
import { intlLocale } from "./locale";

// Short dates as in the prototypes: "26 nov" in pt-PT and "Nov 26" in en-US. Intl in pt-PT writes
// "26/11" with month: "short", so day and month are joined by hand.

const TIME_ZONE = "Europe/Lisbon";
const utc = (date: IsoDate) => new Date(`${date}T12:00:00Z`);

function parts(date: Date, locale: AppLocale, timeZone: string) {
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(intlLocale[locale], { timeZone, ...options }).format(date);
  return {
    day: format({ day: "numeric" }),
    month: format({ month: "short" }).replace(".", ""),
    year: format({ year: "numeric" }),
  };
}

function dayMonth(p: { day: string; month: string }, locale: AppLocale) {
  return locale === "pt" ? `${p.day} ${p.month}` : `${p.month} ${p.day}`;
}

/** "26 nov" / "Nov 26"; with the year when it is not that of `now` ("26 nov 2025"). */
export function formatShortDate(date: Date, locale: AppLocale, now: Date = new Date()): string {
  const p = parts(date, locale, TIME_ZONE);
  const text = dayMonth(p, locale);
  if (p.year === parts(now, locale, TIME_ZONE).year) return text;
  return locale === "pt" ? `${text} ${p.year}` : `${text}, ${p.year}`;
}

/** Words that link the dates of a period (they come from the translations). */
export type RangeWords = { and: string; to: string };

/**
 * A period of days: "4 dez", "18 e 19 nov", "28 a 31 dez", "30 nov a 2 dez" (en: "Dec 4", "Nov 18
 * and 19", "Dec 28 to 31", "Nov 30 to Dec 2").
 */
export function formatDayRange(
  from: IsoDate,
  to: IsoDate,
  locale: AppLocale,
  words: RangeWords,
): string {
  const a = parts(utc(from), locale, "UTC");
  if (from === to) return dayMonth(a, locale);
  const b = parts(utc(to), locale, "UTC");
  const consecutive = utc(to).getTime() - utc(from).getTime() === 86_400_000;
  const joiner = consecutive ? words.and : words.to;
  if (a.month !== b.month || a.year !== b.year) {
    return `${dayMonth(a, locale)} ${words.to} ${dayMonth(b, locale)}`;
  }
  return locale === "pt"
    ? `${a.day} ${joiner} ${b.day} ${b.month}`
    : `${a.month} ${a.day} ${joiner} ${b.day}`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * When it happened, as in the bell (Main.dc.html): "Agora", "Há 5 minutos", "Há 2 horas", "Ontem"
 * and, from then on, the short date. Future dates show the date.
 */
export function formatWhen(date: Date, locale: AppLocale, now: Date = new Date()): string {
  const elapsed = now.getTime() - date.getTime();
  const relative = new Intl.RelativeTimeFormat(intlLocale[locale], { numeric: "auto" });
  const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);
  if (elapsed >= 0 && elapsed < MINUTE) return capitalize(relative.format(0, "second"));
  if (elapsed >= 0 && elapsed < HOUR) {
    return capitalize(relative.format(-Math.floor(elapsed / MINUTE), "minute"));
  }
  const today = parts(now, locale, TIME_ZONE);
  const sameDay = (d: Date) => {
    const p = parts(d, locale, TIME_ZONE);
    return p.day === today.day && p.month === today.month && p.year === today.year;
  };
  if (elapsed >= 0 && sameDay(date)) {
    return capitalize(relative.format(-Math.floor(elapsed / HOUR), "hour"));
  }
  if (elapsed >= 0 && sameDay(new Date(date.getTime() + 24 * HOUR))) {
    return capitalize(relative.format(-1, "day"));
  }
  return formatShortDate(date, locale, now);
}

/** A week's range: "30 nov – 6 dez 2026" (en: "Nov 30 – Dec 6, 2026"). */
export function formatWeekRange(monday: IsoDate, sunday: IsoDate, locale: AppLocale): string {
  const a = parts(utc(monday), locale, "UTC");
  const b = parts(utc(sunday), locale, "UTC");
  const from = a.year === b.year ? dayMonth(a, locale) : `${dayMonth(a, locale)} ${a.year}`;
  return locale === "pt"
    ? `${from} – ${dayMonth(b, locale)} ${b.year}`
    : `${from} – ${dayMonth(b, locale)}, ${b.year}`;
}

/** A week's range without the year, as in the Approvals cards: "23 – 29 nov", "30 nov – 6 dez". */
export function formatWeekRangeShort(monday: IsoDate, sunday: IsoDate, locale: AppLocale): string {
  const a = parts(utc(monday), locale, "UTC");
  const b = parts(utc(sunday), locale, "UTC");
  if (a.month === b.month) {
    return locale === "pt" ? `${a.day} – ${b.day} ${b.month}` : `${a.month} ${a.day} – ${b.day}`;
  }
  return `${dayMonth(a, locale)} – ${dayMonth(b, locale)}`;
}

/** Day and month of a date without a year: "24 jun" / "Jun 24". */
export function formatDayMonth(date: IsoDate, locale: AppLocale): string {
  return dayMonth(parts(utc(date), locale, "UTC"), locale);
}

/** Short weekday: "qua" / "Wed". pt-PT gives "quarta", so it is cut. */
export function formatWeekdayShort(date: IsoDate, locale: AppLocale): string {
  const name = new Intl.DateTimeFormat(intlLocale[locale], {
    weekday: "short",
    timeZone: "UTC",
  }).format(utc(date));
  return locale === "pt" ? name.slice(0, 3) : name;
}

/** Date with the year: "3 dez 2026" / "Dec 3, 2026". */
export function formatLongDate(date: IsoDate, locale: AppLocale): string {
  const p = parts(utc(date), locale, "UTC");
  return locale === "pt" ? `${p.day} ${p.month} ${p.year}` : `${p.month} ${p.day}, ${p.year}`;
}

/** Months of a period: "set – dez 2026"; with different years, "nov 2025 – fev 2026". */
export function formatMonthRange(from: IsoDate, to: IsoDate, locale: AppLocale): string {
  const a = parts(utc(from), locale, "UTC");
  const b = parts(utc(to), locale, "UTC");
  if (a.year !== b.year) return `${a.month} ${a.year} – ${b.month} ${b.year}`;
  if (a.month === b.month) return `${b.month} ${b.year}`;
  return `${a.month} – ${b.month} ${b.year}`;
}

/**
 * Last activity (Developer.dc.html): "Hoje, 10:42", "Ontem, 18:05" and, before that, the date with
 * the year ("27 nov 2026"). Today and yesterday come from Intl, in the session language.
 */
export function formatLastSeen(date: Date, locale: AppLocale, now: Date = new Date()): string {
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TIME_ZONE }) as IsoDate;
  const days = Math.round(
    (Date.parse(`${day(now)}T00:00:00Z`) - Date.parse(`${day(date)}T00:00:00Z`)) / (24 * HOUR),
  );
  if (days === 0 || days === 1) {
    const word = new Intl.RelativeTimeFormat(intlLocale[locale], { numeric: "auto" }).format(
      -days,
      "day",
    );
    const time = new Intl.DateTimeFormat(intlLocale[locale], {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: TIME_ZONE,
    }).format(date);
    return `${word.charAt(0).toLocaleUpperCase()}${word.slice(1)}, ${time}`;
  }
  return formatLongDate(day(date), locale);
}
