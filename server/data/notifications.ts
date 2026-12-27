import "server-only";
import type { NotificationType } from "@/generated/prisma/client";
import { mondayOf, type IsoDate } from "@/lib/dates";
import type { ScopedDb } from "./scoped";

// Bell notification centre (docs/SPECIFICATION.md, "Notifications"). Always reads with the
// company-scoped client and only the person's own notifications.

/** Requests for approvers: they stay visible until resolved. */
export const REQUEST_TYPES: NotificationType[] = [
  "HOURS_SUBMITTED",
  "UNLOCK_REQUESTED",
  "ABSENCE_REQUESTED",
  "VACATION_UNLOCK_REQUESTED",
];

/** How many already handled notifications are shown (pending requests are all shown). */
const RECENT_LIMIT = 30;

export type NotificationView = {
  id: string;
  type: NotificationType;
  createdAt: Date;
  unread: boolean;
  /** Name of whoever did the action (read now, follows anonymisation). */
  by: string | null;
  week?: number;
  lines?: number;
  from?: IsoDate;
  to?: IsoDate;
  decision?: "APPROVED" | "REJECTED";
  note?: string;
  /** Absence requests: vacation or the name of the absence type. */
  absence?: { vacation: true } | { vacation: false; name: string };
  /** Monday of the record's week, to open the grid on that week. */
  monday?: IsoDate;
};

type Data = {
  by?: string;
  week?: number;
  lines?: number;
  from?: IsoDate;
  to?: IsoDate;
  decision?: "APPROVED" | "REJECTED";
  note?: string;
};

// A resolved request no longer appears; the rest always does.
const visible = {
  OR: [{ type: { notIn: REQUEST_TYPES } }, { resolvedAt: null }],
};

export async function countUnreadNotifications(db: ScopedDb, memberId: string) {
  return db.notification.count({ where: { recipientId: memberId, readAt: null, ...visible } });
}

/** The person's notifications, from most recent to oldest. */
export async function loadNotifications(
  db: ScopedDb,
  memberId: string,
): Promise<NotificationView[]> {
  const [pending, recent] = await Promise.all([
    db.notification.findMany({
      where: { recipientId: memberId, type: { in: REQUEST_TYPES }, resolvedAt: null },
    }),
    db.notification.findMany({
      where: { recipientId: memberId, type: { notIn: REQUEST_TYPES } },
      orderBy: { createdAt: "desc" },
      take: RECENT_LIMIT,
    }),
  ]);
  const rows = [...pending, ...recent].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  );
  const data = (row: (typeof rows)[number]) => (row.data ?? {}) as Data;

  const memberIds = [...new Set(rows.flatMap((row) => data(row).by ?? []))];
  const absenceIds = rows
    .filter((row) => row.entityType === "AbsenceRequest")
    .map((r) => r.entityId);
  const weekIds = rows.filter((row) => row.entityType === "TimesheetWeek").map((r) => r.entityId);
  const [members, absences, weeks] = await Promise.all([
    db.member.findMany({
      where: { id: { in: memberIds } },
      select: { id: true, user: { select: { name: true } } },
    }),
    db.absenceRequest.findMany({
      where: { id: { in: absenceIds } },
      select: { id: true, absenceType: { select: { name: true, systemKey: true } } },
    }),
    db.timesheetWeek.findMany({
      where: { id: { in: weekIds } },
      select: { id: true, weekStart: true },
    }),
  ]);
  const weekStarts = new Map(weeks.map((w) => [w.id, w.weekStart.toISOString().slice(0, 10)]));
  const names = new Map(members.map((m) => [m.id, m.user.name]));
  const absenceTypes = new Map(absences.map((a) => [a.id, a.absenceType]));

  return rows.map((row) => {
    const { by, ...rest } = data(row);
    const absenceType = absenceTypes.get(row.entityId);
    const monday = weekStarts.get(row.entityId) ?? (rest.from ? mondayOf(rest.from) : undefined);
    return {
      id: row.id,
      type: row.type,
      createdAt: row.createdAt,
      unread: row.readAt === null,
      by: (by && names.get(by)) ?? null,
      ...rest,
      ...(absenceType && {
        absence:
          absenceType.systemKey === "VACATION"
            ? { vacation: true as const }
            : { vacation: false as const, name: absenceType.name },
      }),
      ...(monday && { monday }),
    };
  });
}

/** Marks the given ones (or all) as read. Returns how many changed. */
export async function markNotificationsRead(
  db: ScopedDb,
  memberId: string,
  ids: string[] | "all",
  now: Date = new Date(),
) {
  const { count } = await db.notification.updateMany({
    where: {
      recipientId: memberId,
      readAt: null,
      ...(ids !== "all" && { id: { in: ids } }),
    },
    data: { readAt: now },
  });
  return count;
}
