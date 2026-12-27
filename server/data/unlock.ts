import "server-only";
import type { IsoDate } from "@/lib/dates";
import type { ScopedDb } from "./scoped";

type Tx = Parameters<Parameters<ScopedDb["$transaction"]>[0]>[0];

const day = (date: IsoDate) => new Date(`${date}T00:00:00Z`);

/**
 * Approved unlock: the whole days go back to draft (every line), so that the person can move hours
 * from one phase to another. The approved hours of those days become pending again and lose the
 * stored hourly cost until approved again.
 */
export async function reopenDays(tx: Tx, memberId: string, from: IsoDate, to: IsoDate) {
  const range = { gte: day(from), lte: day(to) };
  await tx.timeEntry.updateMany({
    where: { memberId, date: range },
    data: {
      status: "DRAFT",
      decidedById: null,
      decidedAt: null,
      decisionNote: null,
      approvedRateCents: null,
    },
  });
  // Absences recorded in the grid (calendar vacation is not touched). The absence request of those
  // lines goes back to draft, with all its days, and leaves Approvals; on submitting again, the
  // same request goes out again.
  const affected = await tx.absence.findMany({
    where: { memberId, date: range, lineId: { not: null }, requestId: { not: null } },
    select: { requestId: true },
  });
  const requestIds = [...new Set(affected.map((a) => a.requestId!))];
  if (requestIds.length > 0) {
    await tx.absenceRequest.updateMany({
      where: { id: { in: requestIds } },
      data: { status: "DRAFT", decidedById: null, decidedAt: null, decisionNote: null },
    });
    await tx.absence.updateMany({
      where: { requestId: { in: requestIds } },
      data: { status: "DRAFT" },
    });
    await tx.notification.updateMany({
      where: { entityId: { in: requestIds }, type: "ABSENCE_REQUESTED", resolvedAt: null },
      data: { resolvedAt: new Date() },
    });
  }
  await tx.absence.updateMany({
    where: { memberId, date: range, lineId: { not: null } },
    data: { status: "DRAFT" },
  });
}
