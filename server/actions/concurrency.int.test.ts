import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";
import type { LineTarget } from "@/server/data/timesheet";

// Simultaneous decisions. A database hook saves "someone else's" decision right after a chosen
// read: that is the moment when, without a lock, the second decision has already read the request
// but has not saved yet.

const session = vi.hoisted(() => ({ ctx: null as unknown }));
const hook = vi.hoisted(() => ({
  next: null as null | {
    model: string;
    operation: string;
    skip: number;
    run: () => Promise<unknown>;
  },
}));
vi.mock("@/server/notifications/email-warning", () => ({ warnByEmail: () => {} }));
vi.mock("@/server/auth/session", () => ({
  getCtx: async () => session.ctx,
  getActionCtx: async () => session.ctx,
}));
vi.mock("@/server/today", () => ({ appToday: () => "2026-12-03" }));
vi.mock("@/server/data/db", async () => {
  const { scopeToCompany } = await import("@/server/data/scoped");
  const { testDb } = await import("@/tests/integration/db");
  const hooked = testDb.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const result = await query(args);
          const next = hook.next;
          if (next && next.model === model && next.operation === operation) {
            if (next.skip > 0) next.skip -= 1;
            else {
              hook.next = null;
              await next.run();
            }
          }
          return result;
        },
      },
    },
  });
  return {
    prisma: testDb,
    forCompany: (id: string) => scopeToCompany(hooked as unknown as typeof testDb, id),
  };
});

const { approveUnlockAction, approveWeekAction, rejectAbsenceAction, rejectLineAction } =
  await import("./approvals");
const {
  addLineAction,
  requestAbsenceAction,
  requestUnlockAction,
  saveCellAction,
  submitWeekAction,
} = await import("./timesheet");
const {
  requestVacationAction,
  requestVacationUnlockAction,
  unlockVacationAction,
  withdrawVacationAction,
} = await import("./vacation");
const { approveAbsenceAction, approveVacationUnlockAction, rejectVacationUnlockAction } =
  await import("./approvals");
const { loadWeek } = await import("@/server/data/timesheet");
const { scopeToCompany } = await import("@/server/data/scoped");

let companyId: string;
let member: Map<string, string>;
const ROLES: Record<string, "USER" | "PM" | "ADMIN"> = {
  pedro: "PM",
  sofia: "PM",
  rui: "PM",
  carlos: "ADMIN",
};
const as = (who: string) => {
  session.ctx = {
    kind: "member",
    memberId: member.get(who),
    companyId,
    userId: "u",
    role: ROLES[who] ?? "USER",
    mustChangePassword: false,
  };
};
const db = () => scopeToCompany(testDb, companyId);
const weekOf = (who: string, monday: string) =>
  testDb.timesheetWeek.findFirstOrThrow({
    where: { memberId: member.get(who), weekStart: new Date(monday) },
    include: { lines: { orderBy: { position: "asc" } } },
  });
/**
 * After the action's next `model.operation` read (skipping the first `skip`), `run` runs: the other
 * person.
 */
const meanwhile = (model: string, operation: string, run: () => Promise<unknown>, skip = 0) => {
  hook.next = { model, operation, skip, run };
};

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  companyId = seeded.companyId;
  member = seeded.memberIds as Map<string, string>;
}, 120_000);

afterAll(async () => {
  hook.next = null;
  await testDb.$disconnect();
});

describe("simultaneous decisions", () => {
  it("approving a week another approver has just decided saves nothing and says it was already handled", async () => {
    const week = await weekOf("joao", "2026-11-30");
    as("pedro");
    meanwhile("TimesheetWeek", "findMany", () =>
      testDb.timeEntry.updateMany({
        where: { line: { weekId: week.id }, status: "SUBMITTED" },
        data: {
          status: "APPROVED",
          decidedById: member.get("carlos"),
          decidedAt: new Date(),
          approvedRateCents: 2200,
        },
      }),
    );
    expect(await approveWeekAction({ weekId: week.id })).toEqual({ ok: false, error: "notFound" });
    expect(hook.next).toBeNull();
    expect(
      await testDb.notification.count({ where: { entityId: week.id, type: "HOURS_APPROVED" } }),
    ).toBe(0);
    expect(
      await testDb.timeEntry.count({
        where: { line: { weekId: week.id }, decidedById: member.get("pedro") },
      }),
    ).toBe(0);
  });

  it("the admin approves a week while a PM rejects a line: approves nothing and says it was already handled", async () => {
    const week = await weekOf("ana", "2026-11-30");
    const [freixo, ...others] = week.lines;
    as("carlos");
    meanwhile("TimesheetWeek", "findMany", () =>
      testDb.timeEntry.updateMany({
        where: { lineId: freixo.id, status: "SUBMITTED" },
        data: {
          status: "REJECTED",
          decisionNote: "Rever",
          decidedById: member.get("pedro"),
          decidedAt: new Date(),
        },
      }),
    );
    expect(await approveWeekAction({ weekId: week.id })).toEqual({ ok: false, error: "notFound" });
    expect(hook.next).toBeNull();
    const rest = await testDb.timeEntry.findMany({
      where: { lineId: { in: others.map((l) => l.id) }, hoursTenths: { gt: 0 } },
    });
    expect(rest.length).toBeGreaterThan(0);
    expect(rest.every((e) => e.status === "SUBMITTED")).toBe(true);
  });

  it("rejecting an already decided line does not create a notice", async () => {
    const week = await weekOf("marta", "2026-11-23");
    const line = week.lines[0];
    as("pedro");
    meanwhile("TimesheetWeek", "findMany", () =>
      testDb.timeEntry.updateMany({
        where: { lineId: line.id, status: "SUBMITTED" },
        data: {
          status: "APPROVED",
          decidedById: member.get("carlos"),
          decidedAt: new Date(),
          approvedRateCents: 2000,
        },
      }),
    );
    expect(await rejectLineAction({ weekId: week.id, lineId: line.id, note: "Rever" })).toEqual({
      ok: false,
      error: "notFound",
    });
    expect(hook.next).toBeNull();
    expect(
      await testDb.notification.count({ where: { entityId: week.id, type: "HOURS_REJECTED" } }),
    ).toBe(0);
    expect(await testDb.timeEntry.count({ where: { lineId: line.id, status: "REJECTED" } })).toBe(
      0,
    );
  });

  it("deciding an already decided unlock does not reopen days or notify", async () => {
    const request = await testDb.unlockRequest.findFirstOrThrow({
      where: { memberId: member.get("joao"), status: "SUBMITTED" },
    });
    as("pedro");
    meanwhile("UnlockRequest", "findMany", () =>
      testDb.unlockRequest.update({
        where: { id: request.id },
        data: {
          status: "REJECTED",
          decisionNote: "Já não é preciso",
          decidedById: member.get("carlos"),
          decidedAt: new Date(),
        },
      }),
    );
    expect(await approveUnlockAction({ id: request.id })).toEqual({
      ok: false,
      error: "notFound",
    });
    expect(hook.next).toBeNull();
    expect(
      await testDb.unlockRequest.findUniqueOrThrow({ where: { id: request.id } }),
    ).toMatchObject({ status: "REJECTED", decidedById: member.get("carlos") });
    expect(
      await testDb.timeEntry.count({
        where: {
          memberId: member.get("joao"),
          date: { gte: request.startDate, lte: request.endDate },
          status: "DRAFT",
        },
      }),
    ).toBe(0);
    expect(
      await testDb.notification.count({ where: { entityId: request.id, type: "UNLOCK_DECIDED" } }),
    ).toBe(0);
  });

  it("deciding an already decided absence changes nothing", async () => {
    const request = await testDb.absenceRequest.findFirstOrThrow({
      where: { memberId: member.get("ana"), status: "SUBMITTED" },
    });
    as("carlos");
    meanwhile("AbsenceRequest", "findMany", () =>
      testDb.absenceRequest.update({
        where: { id: request.id },
        data: { status: "APPROVED", decidedById: member.get("carlos"), decidedAt: new Date() },
      }),
    );
    expect(await rejectAbsenceAction({ id: request.id, note: "Não dá" })).toEqual({
      ok: false,
      error: "notFound",
    });
    expect(hook.next).toBeNull();
    expect(
      await testDb.absenceRequest.findUniqueOrThrow({ where: { id: request.id } }),
    ).toMatchObject({ status: "APPROVED" });
    expect(
      await testDb.absence.count({ where: { requestId: request.id, status: "REJECTED" } }),
    ).toBe(0);
    expect(
      await testDb.notification.count({ where: { entityId: request.id, type: "ABSENCE_DECIDED" } }),
    ).toBe(0);
  });

  it("two vacation requests at the same time for the same days: only one stays", async () => {
    as("ana");
    const vacation = await testDb.absenceType.findFirstOrThrow({
      where: { companyId, systemKey: "VACATION" },
    });
    const date = new Date("2026-12-14");
    // The other request (another tab) saves after this one has already done its checks.
    meanwhile("TimeEntry", "count", async () => {
      const other = await testDb.absenceRequest.create({
        data: {
          companyId,
          memberId: member.get("ana")!,
          absenceTypeId: vacation.id,
          startDate: date,
          endDate: date,
          status: "SUBMITTED",
          submittedAt: new Date(),
        },
      });
      await testDb.absence.create({
        data: {
          companyId,
          memberId: member.get("ana")!,
          absenceTypeId: vacation.id,
          requestId: other.id,
          date,
          hoursTenths: 80,
          status: "SUBMITTED",
        },
      });
    });
    expect(await requestVacationAction({ dates: ["2026-12-14"] })).toEqual({
      ok: false,
      error: "taken",
    });
    expect(hook.next).toBeNull();
    expect(
      await testDb.absence.count({
        where: { memberId: member.get("ana"), date, absenceTypeId: vacation.id },
      }),
    ).toBe(1);
  });

  it("approving a week while a PM approves the unlock of one of its days: approves nothing and the returned hours stay in draft", async () => {
    const week = await weekOf("pedro", "2026-11-30");
    const day = new Date("2026-12-03");
    as("carlos");
    // The unlock returns the day to draft (like reopenDays) after the admin reads the week's
    // entries, already inside the transaction (the second read of entries).
    meanwhile(
      "TimeEntry",
      "findMany",
      () =>
        testDb.timeEntry.updateMany({
          where: { line: { weekId: week.id }, date: day },
          data: { status: "DRAFT", decidedById: null, decidedAt: null, approvedRateCents: null },
        }),
      1,
    );
    expect(await approveWeekAction({ weekId: week.id })).toEqual({ ok: false, error: "notFound" });
    expect(hook.next).toBeNull();
    const reopened = await testDb.timeEntry.findMany({
      where: { line: { weekId: week.id }, date: day, hoursTenths: { gt: 0 } },
    });
    expect(reopened.length).toBeGreaterThan(0);
    expect(reopened.every((e) => e.status === "DRAFT" && e.approvedRateCents === null)).toBe(true);
    expect(
      await testDb.timeEntry.count({ where: { line: { weekId: week.id }, status: "APPROVED" } }),
    ).toBe(0);
  });

  it("vacation: a day taken in the meantime is refused even if the total number of days does not change", async () => {
    as("ana");
    const vacation = await testDb.absenceType.findFirstOrThrow({
      where: { companyId, systemKey: "VACATION" },
    });
    const date = new Date("2026-12-16");
    const dropped = await testDb.absence.findFirstOrThrow({
      where: {
        memberId: member.get("ana"),
        absenceTypeId: vacation.id,
        status: { in: ["SUBMITTED", "APPROVED"] },
        date: { gte: new Date("2026-01-01"), lte: new Date("2026-12-31") },
      },
    });
    // At the same time: the admin refuses one of her days and another tab sets the requested day.
    meanwhile("TimeEntry", "count", async () => {
      await testDb.absence.update({ where: { id: dropped.id }, data: { status: "REJECTED" } });
      const other = await testDb.absenceRequest.create({
        data: {
          companyId,
          memberId: member.get("ana")!,
          absenceTypeId: vacation.id,
          startDate: date,
          endDate: date,
          status: "SUBMITTED",
          submittedAt: new Date(),
        },
      });
      await testDb.absence.create({
        data: {
          companyId,
          memberId: member.get("ana")!,
          absenceTypeId: vacation.id,
          requestId: other.id,
          date,
          hoursTenths: 80,
          status: "SUBMITTED",
        },
      });
    });
    expect(await requestVacationAction({ dates: ["2026-12-16"] })).toEqual({
      ok: false,
      error: "taken",
    });
    expect(hook.next).toBeNull();
    expect(
      await testDb.absence.count({
        where: { memberId: member.get("ana"), date, absenceTypeId: vacation.id },
      }),
    ).toBe(1);
  });

  it("two vacation requests in parallel (double click) for the same days: only one stays", async () => {
    as("ana");
    const results = await Promise.all([
      requestVacationAction({ dates: ["2026-12-15"] }),
      requestVacationAction({ dates: ["2026-12-15"] }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(
      await testDb.absence.count({
        where: { memberId: member.get("ana"), date: new Date("2026-12-15") },
      }),
    ).toBe(1);
  });

  it("two PMs approve different lines at the same time: the person is notified once that the week was approved", async () => {
    // Ana records a week with one Freixo line (PM Pedro) and one Breiner line (PM Sofia).
    const M = "2027-02-08";
    const days = ["2027-02-08", "2027-02-09", "2027-02-10", "2027-02-11", "2027-02-12"];
    as("ana");
    const targets = (await loadWeek(db(), member.get("ana")!, "2026-11-30")).lines.map(
      (l) => l.target,
    );
    const ids: string[] = [];
    for (const target of [targets[0], targets[2]]) {
      const added = await addLineAction({ monday: M, target });
      ids.push(added.ok ? added.lines[0].id : "");
    }
    for (const date of days) {
      for (const lineId of ids) {
        expect(await saveCellAction({ monday: M, lineId, date, hours: "4" })).toEqual({ ok: true });
      }
    }
    expect(await submitWeekAction({ monday: M })).toEqual({ ok: true, autoApproved: false });
    const week = await weekOf("ana", M);

    const decide = (who: string) => {
      as(who);
      return approveWeekAction({ weekId: week.id });
    };
    const results = await Promise.all([decide("pedro"), decide("sofia")]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(
      await testDb.notification.count({ where: { entityId: week.id, type: "HOURS_APPROVED" } }),
    ).toBe(1);
  });
});

// Vacation with the same flow as hours.
describe("vacation: withdrawing and unlocking at the same time", () => {
  const vacationOf = (who: string, date: string) =>
    testDb.absence.findMany({
      where: {
        memberId: member.get(who),
        date: new Date(`${date}T00:00:00Z`),
        absenceType: { systemKey: "VACATION" },
      },
      select: { status: true },
    });

  it("the person withdraws the request while the admin approves it: only one wins and the admin gets 'already handled'", async () => {
    const request = await testDb.absenceRequest.findFirstOrThrow({
      where: {
        memberId: member.get("ana"),
        status: "SUBMITTED",
        startDate: new Date("2026-12-15T00:00:00Z"),
      },
    });
    as("carlos");
    meanwhile("AbsenceRequest", "findMany", async () => {
      as("ana");
      expect(await withdrawVacationAction({ requestId: request.id })).toEqual({
        ok: true,
        days: 1,
      });
    });
    expect(await approveAbsenceAction({ id: request.id })).toEqual({
      ok: false,
      error: "notFound",
    });
    expect(hook.next).toBeNull();
    expect(
      await testDb.absenceRequest.findUniqueOrThrow({ where: { id: request.id } }),
    ).toMatchObject({ status: "CANCELLED", decidedById: null });
    expect(await vacationOf("ana", "2026-12-15")).toEqual([{ status: "CANCELLED" }]);
  });

  it("two clicks in a row on the unlock request create a single request", async () => {
    as("marta");
    const results = await Promise.all([
      requestVacationUnlockAction({ dates: ["2026-12-28", "2026-12-29"], reason: "Preciso" }),
      requestVacationUnlockAction({ dates: ["2026-12-28", "2026-12-29"], reason: "Preciso" }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, error: "alreadyRequested" });
    expect(
      await testDb.vacationUnlockRequest.count({ where: { memberId: member.get("marta") } }),
    ).toBe(1);
  });

  it("two admins decide the same unlock at the same time: only one wins", async () => {
    const request = await testDb.vacationUnlockRequest.findFirstOrThrow({
      where: { memberId: member.get("marta"), status: "SUBMITTED" },
    });
    as("carlos");
    // Another admin (Sofia, promoted) refuses after Carlos has read the request.
    meanwhile("VacationUnlockRequest", "findMany", async () => {
      session.ctx = { ...(session.ctx as object), memberId: member.get("sofia"), role: "ADMIN" };
      expect(await rejectVacationUnlockAction({ id: request.id, note: "Fecho de ano" })).toEqual({
        ok: true,
      });
    });
    expect(await approveVacationUnlockAction({ id: request.id })).toEqual({
      ok: false,
      error: "notFound",
    });
    expect(hook.next).toBeNull();
    expect(
      await testDb.vacationUnlockRequest.findUniqueOrThrow({ where: { id: request.id } }),
    ).toMatchObject({ status: "REJECTED", decidedById: member.get("sofia") });
    expect(await vacationOf("marta", "2026-12-28")).toEqual([{ status: "APPROVED" }]);
    expect(
      await testDb.notification.count({
        where: { entityId: request.id, type: "VACATION_UNLOCK_DECIDED" },
      }),
    ).toBe(1);
  });

  it("the admin unlocks directly while the person asks to unlock the same day: no request is left stuck", async () => {
    as("marta");
    // The admin unlocks after Marta's request has seen her vacation as approved.
    meanwhile("Absence", "findMany", async () => {
      as("carlos");
      expect(
        await unlockVacationAction({
          date: "2026-12-30",
          memberIds: [member.get("marta")],
          reason: "Dia da empresa",
        }),
      ).toEqual({ ok: true, people: 1 });
    });
    expect(
      await requestVacationUnlockAction({ dates: ["2026-12-30"], reason: "Preciso do dia" }),
    ).toEqual({ ok: false, error: "notApproved" });
    expect(hook.next).toBeNull();
    expect(
      await testDb.vacationUnlockRequest.count({
        where: { memberId: member.get("marta"), status: "SUBMITTED" },
      }),
    ).toBe(0);
    expect(await vacationOf("marta", "2026-12-30")).toEqual([{ status: "CANCELLED" }]);
  });
});

// Absence and unlock requests made twice (two tabs, the network repeating the request, double
// click). The "other tab" runs after the action has already read the week (the read of unlocks in
// loadWeek), before saving.
describe("repeated requests (point 23)", () => {
  /** A Doença (sick leave) line with 2 days in a future week, in draft. */
  const sickLine = async (who: string, monday: string, dates: string[]) => {
    as(who);
    const sick = await testDb.absenceType.findFirstOrThrow({
      where: { companyId, name: "Doença" },
    });
    const added = await addLineAction({
      monday,
      target: { kind: "absence", absenceTypeId: sick.id },
    });
    if (!added.ok) throw new Error("line");
    const lineId = added.lines[0].id;
    for (const date of dates) {
      expect(await saveCellAction({ monday, lineId, date, hours: "8" })).toEqual({ ok: true });
    }
    return lineId;
  };
  const requestsOf = (lineId: string) => testDb.absenceRequest.findMany({ where: { lineId } });
  type Notice = "ABSENCE_REQUESTED" | "UNLOCK_REQUESTED";
  /** Every notice of this type (to see how many the test created). */
  const notices = (type: Notice) => testDb.notification.count({ where: { type } });
  const noticesOf = (id: string, type: Notice) =>
    testDb.notification.count({ where: { entityId: id, type } });

  /**
   * A week the person already submitted (before 30 Nov), the phase and two consecutive closed days.
   */
  const closedWeek = async (who: string, skip = 0) => {
    const week = await testDb.timesheetWeek.findFirstOrThrow({
      where: {
        memberId: member.get(who),
        weekStart: { lt: new Date("2026-11-30") },
        lines: { some: { phaseId: { not: null } } },
      },
      orderBy: { weekStart: "desc" },
      skip,
    });
    const monday = week.weekStart.toISOString().slice(0, 10);
    const view = await loadWeek(db(), member.get(who)!, monday);
    const line = view.lines.find((l) => l.target.kind === "phase")!;
    const phaseId = line.target.kind === "phase" ? line.target.phaseId : "";
    const dates = view.days
      .filter((d) => d.block === null && !view.editableDays.includes(d.date))
      .slice(0, 2)
      .map((d) => d.date);
    expect(dates).toHaveLength(2);
    return { monday, phaseId, dates, reason: "Horas na fase errada" };
  };
  const unlocksOf = (who: string, monday: string) =>
    testDb.unlockRequest.findMany({
      where: {
        memberId: member.get(who),
        startDate: { gte: new Date(monday) },
        endDate: { lte: new Date(new Date(monday).getTime() + 6 * 86_400_000) },
      },
    });

  it("another tab requests the same absence after this one has already checked: does not save a second request", async () => {
    const lineId = await sickLine("sofia", "2027-01-11", ["2027-01-12", "2027-01-13"]);
    const before = await notices("ABSENCE_REQUESTED");
    meanwhile("UnlockRequest", "findMany", async () => {
      expect(await requestAbsenceAction({ monday: "2027-01-11", lineId })).toMatchObject({
        ok: true,
      });
    });
    expect(await requestAbsenceAction({ monday: "2027-01-11", lineId })).toEqual({
      ok: false,
      error: "locked",
    });
    expect(hook.next).toBeNull();
    const requests = await requestsOf(lineId);
    expect(requests).toHaveLength(1);
    // Only the notices of the request that remained.
    const sent = await noticesOf(requests[0].id, "ABSENCE_REQUESTED");
    expect(sent).toBeGreaterThan(0);
    expect(await notices("ABSENCE_REQUESTED")).toBe(before + sent);
  });

  it("submitting the week in another tab while the absence is being requested: no empty request is left", async () => {
    // The whole week on sick leave, so that it can be submitted.
    const lineId = await sickLine("sofia", "2027-01-18", [
      "2027-01-18",
      "2027-01-19",
      "2027-01-20",
      "2027-01-21",
      "2027-01-22",
    ]);
    const before = await notices("ABSENCE_REQUESTED");
    meanwhile("UnlockRequest", "findMany", async () => {
      expect(await submitWeekAction({ monday: "2027-01-18" })).toMatchObject({ ok: true });
    });
    expect(await requestAbsenceAction({ monday: "2027-01-18", lineId })).toEqual({
      ok: false,
      error: "locked",
    });
    expect(hook.next).toBeNull();
    const requests = await requestsOf(lineId);
    expect(requests).toHaveLength(1);
    expect(await testDb.absence.count({ where: { lineId, requestId: requests[0].id } })).toBe(5);
    const sent = await noticesOf(requests[0].id, "ABSENCE_REQUESTED");
    expect(sent).toBeGreaterThan(0);
    expect(await notices("ABSENCE_REQUESTED")).toBe(before + sent);
  });

  it("two clicks in a row on the absence request create a single request", async () => {
    const lineId = await sickLine("sofia", "2027-01-25", ["2027-01-26", "2027-01-27"]);
    const results = await Promise.all([
      requestAbsenceAction({ monday: "2027-01-25", lineId }),
      requestAbsenceAction({ monday: "2027-01-25", lineId }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await requestsOf(lineId)).toHaveLength(1);
  });

  it("another tab asks for the same unlock after this one has already checked: one request stays and the notices go out once", async () => {
    as("rui");
    const input = await closedWeek("rui");
    const before = await notices("UNLOCK_REQUESTED");
    meanwhile("UnlockRequest", "findMany", async () => {
      expect(await requestUnlockAction(input)).toMatchObject({ ok: true, approved: false });
    });
    expect(await requestUnlockAction(input)).toEqual({ ok: false, error: "alreadyRequested" });
    expect(hook.next).toBeNull();
    const unlocks = await unlocksOf("rui", input.monday);
    expect(unlocks).toHaveLength(1);
    const sent = await noticesOf(unlocks[0].id, "UNLOCK_REQUESTED");
    expect(sent).toBeGreaterThan(0);
    expect(await notices("UNLOCK_REQUESTED")).toBe(before + sent);
  });

  it("the admin asks for the same unlock in another tab: a single approved unlock stays", async () => {
    // Carlos has no weeks with phases: Sofia, promoted to admin.
    as("sofia");
    session.ctx = { ...(session.ctx as object), role: "ADMIN" };
    const input = await closedWeek("sofia");
    meanwhile("UnlockRequest", "findMany", async () => {
      expect(await requestUnlockAction(input)).toMatchObject({ ok: true, approved: true });
    });
    expect(await requestUnlockAction(input)).toEqual({ ok: false, error: "alreadyRequested" });
    expect(hook.next).toBeNull();
    const unlocks = await unlocksOf("sofia", input.monday);
    expect(unlocks.map((u) => u.status)).toEqual(["APPROVED"]);
  });

  it("two clicks in a row on the unlock request create a single request", async () => {
    as("rui");
    const input = await closedWeek("rui", 1);
    const results = await Promise.all([requestUnlockAction(input), requestUnlockAction(input)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await unlocksOf("rui", input.monday)).toHaveLength(1);
  });

  it("asking for two days with the middle one already unlocked still gives one request", async () => {
    as("rui");
    const { monday, phaseId, reason } = await closedWeek("rui", 2);
    const closed = async () => {
      const view = await loadWeek(db(), member.get("rui")!, monday);
      return view.days
        .filter((d) => d.block === null && !view.editableDays.includes(d.date))
        .map((d) => d.date);
    };
    const [first, middle, third] = await closed();
    // The middle day has already been unlocked (approved and still open).
    await testDb.unlockRequest.create({
      data: {
        companyId,
        memberId: member.get("rui")!,
        phaseId,
        startDate: new Date(middle),
        endDate: new Date(middle),
        reason: "Antes",
        status: "APPROVED",
        submittedAt: new Date(),
        decidedAt: new Date(),
      },
    });
    expect((await closed()).slice(0, 2)).toEqual([first, third]);
    expect(await requestUnlockAction({ monday, phaseId, dates: [first, third], reason })).toEqual({
      ok: true,
      approved: false,
      from: first,
      to: third,
    });
  });
});

// "Submeter semana" (submit week) twice: two tabs, the network repeating the request, or the
// absence's "Pedir" in another tab.
describe("submitting the week twice (point 24)", () => {
  const WEEKDAYS = (monday: string) =>
    [0, 1, 2, 3, 4].map((i) =>
      new Date(new Date(`${monday}T00:00:00Z`).getTime() + i * 86_400_000)
        .toISOString()
        .slice(0, 10),
    );
  /** A new line in the week, with 8 h on each of the days. */
  const fillLine = async (
    monday: string,
    target: LineTarget | { kind: "absence"; absenceTypeId: string },
    dates: string[],
  ) => {
    const added = await addLineAction({ monday, target });
    if (!added.ok) throw new Error("line");
    const lineId = added.lines[0].id;
    for (const date of dates) {
      expect(await saveCellAction({ monday, lineId, date, hours: "8" })).toEqual({ ok: true });
    }
    return lineId;
  };
  const sickTarget = async () => {
    const sick = await testDb.absenceType.findFirstOrThrow({
      where: { companyId, name: "Doença" },
    });
    return { kind: "absence" as const, absenceTypeId: sick.id };
  };
  /** A phase where João records hours. */
  const phaseTarget = async () => {
    const view = await loadWeek(db(), member.get("joao")!, "2026-11-30");
    return view.lines.find((l) => l.target.kind === "phase")!.target;
  };
  const requestsOf = (lineId: string) => testDb.absenceRequest.findMany({ where: { lineId } });
  const notices = (type: "ABSENCE_REQUESTED" | "HOURS_SUBMITTED") =>
    testDb.notification.count({ where: { type } });
  const submittedLogs = (weekId: string) =>
    testDb.auditLog.count({ where: { entityId: weekId, action: "timesheet.submitted" } });

  it("another tab submits the same week after this one has already read it: does not create an empty absence request or duplicate notices", async () => {
    const M = "2027-03-01";
    as("joao");
    const lineId = await fillLine(M, await sickTarget(), WEEKDAYS(M));
    const before = await notices("ABSENCE_REQUESTED");
    meanwhile("UnlockRequest", "findMany", async () => {
      expect(await submitWeekAction({ monday: M })).toEqual({ ok: true, autoApproved: false });
    });
    expect(await submitWeekAction({ monday: M })).toEqual({ ok: false, error: "locked" });
    expect(hook.next).toBeNull();
    const requests = await requestsOf(lineId);
    expect(requests).toHaveLength(1);
    expect(await testDb.absence.count({ where: { lineId, requestId: requests[0].id } })).toBe(5);
    const sent = await testDb.notification.count({
      where: { entityId: requests[0].id, type: "ABSENCE_REQUESTED" },
    });
    expect(sent).toBeGreaterThan(0);
    expect(await notices("ABSENCE_REQUESTED")).toBe(before + sent);
    expect(await submittedLogs((await weekOf("joao", M)).id)).toBe(1);
  });

  it("another tab submits a week with hours after this one has already read it: the approvers are notified once", async () => {
    const M = "2027-03-08";
    as("joao");
    await fillLine(M, await phaseTarget(), WEEKDAYS(M));
    meanwhile("UnlockRequest", "findMany", async () => {
      expect(await submitWeekAction({ monday: M })).toEqual({ ok: true, autoApproved: false });
    });
    expect(await submitWeekAction({ monday: M })).toEqual({ ok: false, error: "locked" });
    expect(hook.next).toBeNull();
    const week = await weekOf("joao", M);
    const sent = await testDb.notification.findMany({
      where: { entityId: week.id, type: "HOURS_SUBMITTED" },
      select: { recipientId: true, resolvedAt: true },
    });
    expect(sent.length).toBeGreaterThan(0);
    expect(new Set(sent.map((n) => n.recipientId)).size).toBe(sent.length);
    expect(sent.every((n) => n.resolvedAt === null)).toBe(true);
    expect(await submittedLogs(week.id)).toBe(1);
  });

  it("requesting the absence in another tab after this one has already read the week: it is submitted without a second request", async () => {
    const M = "2027-03-15";
    as("joao");
    const lineId = await fillLine(M, await sickTarget(), WEEKDAYS(M));
    const before = await notices("ABSENCE_REQUESTED");
    meanwhile("UnlockRequest", "findMany", async () => {
      expect(await requestAbsenceAction({ monday: M, lineId })).toMatchObject({ ok: true });
    });
    expect(await submitWeekAction({ monday: M })).toEqual({ ok: true, autoApproved: false });
    expect(hook.next).toBeNull();
    const requests = await requestsOf(lineId);
    expect(requests).toHaveLength(1);
    expect(await testDb.absence.count({ where: { lineId, requestId: requests[0].id } })).toBe(5);
    const sent = await testDb.notification.count({
      where: { entityId: requests[0].id, type: "ABSENCE_REQUESTED" },
    });
    expect(sent).toBeGreaterThan(0);
    expect(await notices("ABSENCE_REQUESTED")).toBe(before + sent);
  });

  it("two clicks in a row on Submit week: a single submission", async () => {
    const M = "2027-04-05";
    as("joao");
    const lineId = await fillLine(M, await sickTarget(), WEEKDAYS(M));
    const results = await Promise.all([
      submitWeekAction({ monday: M }),
      submitWeekAction({ monday: M }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, error: "locked" });
    expect(await requestsOf(lineId)).toHaveLength(1);
  });

  it("submitting again in two tabs after an unlock: only the reopened request stays and the notices are not duplicated", async () => {
    const M = "2027-04-12";
    const [mon, tue, wed, thu, fri] = WEEKDAYS(M);
    as("joao");
    const phase = await phaseTarget();
    await fillLine(M, phase, [mon, tue, wed]);
    const lineId = await fillLine(M, await sickTarget(), [thu, fri]);
    expect(await submitWeekAction({ monday: M })).toEqual({ ok: true, autoApproved: false });
    const [first] = await requestsOf(lineId);
    // Thursday and Friday unlocked (approved and still open): the request goes back to draft.
    const { reopenDays } = await import("@/server/data/unlock");
    await testDb.unlockRequest.create({
      data: {
        companyId,
        memberId: member.get("joao")!,
        phaseId: phase.kind === "phase" ? phase.phaseId : "",
        startDate: new Date(thu),
        endDate: new Date(fri),
        reason: "Dias trocados",
        status: "APPROVED",
        submittedAt: new Date(),
        decidedAt: new Date(),
      },
    });
    await db().$transaction((tx) => reopenDays(tx, member.get("joao")!, thu, fri));
    expect((await requestsOf(lineId)).map((r) => r.status)).toEqual(["DRAFT"]);

    const before = await notices("ABSENCE_REQUESTED");
    meanwhile("UnlockRequest", "findMany", async () => {
      expect(await submitWeekAction({ monday: M })).toEqual({ ok: true, autoApproved: false });
    });
    expect(await submitWeekAction({ monday: M })).toEqual({ ok: false, error: "locked" });
    expect(hook.next).toBeNull();
    const requests = await requestsOf(lineId);
    expect(requests.map((r) => [r.id, r.status])).toEqual([[first.id, "SUBMITTED"]]);
    expect(await testDb.absence.count({ where: { lineId, requestId: first.id } })).toBe(2);
    const open = await testDb.notification.count({
      where: { entityId: first.id, type: "ABSENCE_REQUESTED", resolvedAt: null },
    });
    expect(open).toBeGreaterThan(0);
    expect(await notices("ABSENCE_REQUESTED")).toBe(before + open);
  });
});
