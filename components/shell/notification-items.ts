import type { getTranslations } from "next-intl/server";
import type { AppLocale, AppPathname } from "@/i18n/routing";
import { weekParam } from "@/lib/dates";
import { formatDayRange, formatWhen } from "@/lib/format/dates";
import { REQUEST_TYPES, type NotificationView } from "@/server/data/notifications";

// Text of each bell notification, built from its type and data (Main.dc.html): title, quoted note
// when there is one, and when it happened.

export type NotificationItem = {
  id: string;
  title: string;
  note?: string;
  when: string;
  unread: boolean;
  /** Where the associated record is. */
  href: NotificationHref;
};

type Translate = Awaited<ReturnType<typeof getTranslations<"Shell.notifications">>>;

export type NotificationHref = { pathname: AppPathname; query?: { semana: string } };

// Requests open in the Approvals of whoever decides (the exact request came with the screen, in
// Phase 5); decisions open the requester's grid, on the week of the record.
const hrefFor = (view: NotificationView): NotificationHref =>
  REQUEST_TYPES.includes(view.type)
    ? { pathname: "/aprovacoes" }
    : { pathname: "/horas", ...(view.monday && { query: { semana: weekParam(view.monday) } }) };

export function notificationItems(
  views: NotificationView[],
  t: Translate,
  locale: AppLocale,
  now: Date = new Date(),
): NotificationItem[] {
  const words = { and: t("range.and"), to: t("range.to") };
  return views.map((view) => {
    const values = {
      name: view.by ?? t("someone"),
      week: view.week ?? 0,
      lines: view.lines ?? 0,
      period: view.from ? formatDayRange(view.from, view.to ?? view.from, locale, words) : "",
      decision: view.decision ?? "APPROVED",
      vacation: view.absence?.vacation === false ? "no" : "yes",
      type: view.absence?.vacation === false ? view.absence.name : "",
    };
    return {
      id: view.id,
      title: t(`types.${view.type}`, values),
      ...(view.note && { note: view.note }),
      when: formatWhen(view.createdAt, locale, now),
      unread: view.unread,
      href: hrefFor(view),
    };
  });
}
