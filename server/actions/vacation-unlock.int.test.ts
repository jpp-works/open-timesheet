import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";

// Vacation with the same flow as hours: withdrawing a pending request, requesting and deciding the
// unlock of approved days, and the admin's direct unlock. Seed: today = 3 Dec 2026; Ana has 4 Dec
// approved (week 49 already submitted) and 28-31 Dec pending; Rui has 21-31 Dec approved; Carlos is
// the admin.

const session = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/server/notifications/email-warning", () => ({ warnByEmail: () => {} }));
vi.mock("@/server/auth/session", () => ({
  getCtx: async () => session.ctx,
  getActionCtx: async () => session.ctx,
}));
vi.mock("@/server/today", () => ({ appToday: () => "2026-12-03" }));
vi.mock("@/server/data/db", async () => {
  const { scopeToCompany } = await import("@/server/data/scoped");
  const { testDb } = await import("@/tests/integration/db");
  return { prisma: testDb, forCompany: (id: string) => scopeToCompany(testDb, id) };
});

const {
  requestVacationAction,
  requestVacationUnlockAction,
  unlockVacationAction,
  withdrawVacationAction,
} = await import("./vacation");
const { approveVacationUnlockAction, rejectAbsenceAction, rejectVacationUnlockAction } =
  await import("./approvals");
const { addCalendarDayAction } = await import("./calendar");
const { saveCellAction, submitWeekAction } = await import("./timesheet");
const { countApprovals, loadAbsenceApprovals, loadVacationUnlockApprovals } =
  await import("@/server/data/approvals");
const { loadNotifications } = await import("@/server/data/notifications");
const { loadVacationYear } = await import("@/server/data/vacation");
const { loadWeek } = await import("@/server/data/timesheet");
const { scopeToCompany } = await import("@/server/data/scoped");

let companyId: string;
let otherCompanyId: string;
let member: Map<string, string>;
const ROLES: Record<string, "USER" | "PM" | "ADMIN"> = {
  pedro: "PM",
  sofia: "PM",
  rui: "PM",
  carlos: "ADMIN",
};
const as = (who: string, role = ROLES[who] ?? "USER") => {
  session.ctx = {
    kind: "member",
    memberId: member.get(who),
    companyId,
    userId: `user-${who}`,
    role,
    mustChangePassword: false,
  };
};
const id = (who: string) => member.get(who)!;
const db = () => scopeToCompany(testDb, companyId);
const year = (who: string) => loadVacationYear(db(), id(who), 2026);
const approver = (who: string) => ({ memberId: id(who), role: ROLES[who] ?? "USER" });
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const vacationDays = (who: string, status: "APPROVED" | "SUBMITTED" | "CANCELLED") =>
  testDb.absence
    .findMany({
      where: { memberId: id(who), status, absenceType: { systemKey: "VACATION" } },
      select: { date: true },
      orderBy: { date: "asc" },
    })
    .then((rows) => rows.map((r) => r.date.toISOString().slice(0, 10)));
const audit = (action: string) =>
  testDb.auditLog.findMany({ where: { companyId, action }, orderBy: { at: "asc" } });
/** The person's pending unlock request, created as if they had made it. */
const unlockRequestOf = (who: string) =>
  testDb.vacationUnlockRequest.findFirstOrThrow({
    where: { memberId: id(who), status: "SUBMITTED" },
    orderBy: { submittedAt: "desc" },
  });

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  companyId = seeded.companyId;
  member = seeded.memberIds as Map<string, string>;
  otherCompanyId = (
    await testDb.company.findFirstOrThrow({ where: { id: { not: companyId }, isDemo: false } })
  ).id;
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

describe("withdrawing a pending vacation request", () => {
  it("an already approved request, or another person's, cannot be withdrawn", async () => {
    const approved = await testDb.absenceRequest.findFirstOrThrow({
      where: { memberId: id("ana"), status: "APPROVED", startDate: day("2026-12-04") },
    });
    const pending = await testDb.absenceRequest.findFirstOrThrow({
      where: { memberId: id("ana"), status: "SUBMITTED" },
    });
    as("ana");
    expect(await withdrawVacationAction({ requestId: approved.id })).toEqual({
      ok: false,
      error: "notFound",
    });
    as("marta");
    expect(await withdrawVacationAction({ requestId: pending.id })).toEqual({
      ok: false,
      error: "notFound",
    });
    expect(await vacationDays("ana", "SUBMITTED")).toHaveLength(4);
    expect(await vacationDays("ana", "APPROVED")).toContain("2026-12-04");
  });

  it("withdrawing returns the days to the balance and removes the request from Approvals and from the admin's bell", async () => {
    const pending = await testDb.absenceRequest.findFirstOrThrow({
      where: { memberId: id("ana"), status: "SUBMITTED" },
    });
    // The notice the admin got when Ana made the request.
    await testDb.notification.create({
      data: {
        companyId,
        recipientId: id("carlos"),
        type: "ABSENCE_REQUESTED",
        entityType: "AbsenceRequest",
        entityId: pending.id,
        data: { by: id("ana"), from: "2026-12-28", to: "2026-12-31" },
      },
    });
    expect((await year("ana")).balance.availableDays).toBe(6);

    as("ana");
    expect(await withdrawVacationAction({ requestId: pending.id })).toEqual({ ok: true, days: 4 });

    const ana = await year("ana");
    expect(ana.pending).toEqual([]);
    expect(ana.balance).toMatchObject({ pendingDays: 0, availableDays: 10 });
    expect(await vacationDays("ana", "CANCELLED")).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
    ]);
    const request = await testDb.absenceRequest.findUniqueOrThrow({ where: { id: pending.id } });
    expect(request.status).toBe("CANCELLED");
    const items = await loadAbsenceApprovals(db(), approver("carlos"));
    expect(items.some((i) => i.id === pending.id)).toBe(false);
    const bell = await loadNotifications(db(), id("carlos"));
    expect(bell.some((n) => n.type === "ABSENCE_REQUESTED" && n.from === "2026-12-28")).toBe(false);
    const [entry] = await audit("vacation.withdrawn");
    expect(entry).toMatchObject({ entityId: pending.id, actorUserId: "user-ana" });

    // Withdrawing again does nothing any more.
    expect(await withdrawVacationAction({ requestId: pending.id })).toEqual({
      ok: false,
      error: "notFound",
    });
  });

  it("requesting vacation again on a cancelled day: the balance and the grid are right", async () => {
    as("ana");
    expect(await requestVacationAction({ dates: ["2026-12-28", "2026-12-29"] })).toMatchObject({
      ok: true,
      days: 2,
    });
    const ana = await year("ana");
    expect(ana.pending).toEqual(["2026-12-28", "2026-12-29"]);
    expect(ana.balance).toMatchObject({ pendingDays: 2, availableDays: 8 });
    const week = await loadWeek(db(), id("ana"), "2026-12-28");
    expect(week.days.slice(0, 3).map((d) => d.block)).toEqual([
      "vacationPending",
      "vacationPending",
      null,
    ]);
  });

  it("withdrawing a request with days in an already submitted week reopens those days", async () => {
    // João submitted the week of 14 Dec early and only then requested vacation on the 17th.
    await testDb.timesheetWeek.create({
      data: {
        companyId,
        memberId: id("joao"),
        weekStart: day("2026-12-14"),
        submittedAt: new Date("2026-12-03T09:00:00Z"),
      },
    });
    as("joao");
    expect(await requestVacationAction({ dates: ["2026-12-17"] })).toMatchObject({ ok: true });
    const request = await testDb.absenceRequest.findFirstOrThrow({
      where: { memberId: id("joao"), status: "SUBMITTED", startDate: day("2026-12-17") },
    });
    expect(await withdrawVacationAction({ requestId: request.id })).toEqual({ ok: true, days: 1 });
    const week = await loadWeek(db(), id("joao"), "2026-12-14");
    expect(week.editableDays).toEqual(["2026-12-17"]);
  });

  it("refusing pending vacation with days in an already submitted week also reopens those days", async () => {
    as("joao");
    expect(await requestVacationAction({ dates: ["2026-12-16"] })).toMatchObject({ ok: true });
    const request = await testDb.absenceRequest.findFirstOrThrow({
      where: { memberId: id("joao"), status: "SUBMITTED", startDate: day("2026-12-16") },
    });
    as("carlos");
    expect(await rejectAbsenceAction({ id: request.id, note: "Equipa curta" })).toEqual({
      ok: true,
    });
    const week = await loadWeek(db(), id("joao"), "2026-12-14");
    expect(week.editableDays).toEqual(["2026-12-16", "2026-12-17"]);
  });
});

describe("requesting the unlock of approved vacation", () => {
  it("requires a reason and only accepts the person's own approved vacation, consecutive, in the current year", async () => {
    as("marta");
    expect(await requestVacationUnlockAction({ dates: ["2026-12-28"], reason: "  " })).toEqual({
      ok: false,
      error: "reasonRequired",
    });
    // A day without vacation for Marta (Ana's does not count).
    expect(await requestVacationUnlockAction({ dates: ["2026-12-04"], reason: "x" })).toEqual({
      ok: false,
      error: "notApproved",
    });
    // 28 and 30 without the 29 in between.
    expect(
      await requestVacationUnlockAction({ dates: ["2026-12-28", "2026-12-30"], reason: "x" }),
    ).toEqual({ ok: false, error: "notContiguous" });
    // Year already closed.
    await testDb.absence.create({
      data: {
        companyId,
        memberId: id("marta"),
        absenceTypeId: (await testDb.absenceType.findFirstOrThrow({
          where: { companyId, systemKey: "VACATION" },
        }))!.id,
        date: day("2025-12-29"),
        hoursTenths: 80,
        status: "APPROVED",
      },
    });
    expect(await requestVacationUnlockAction({ dates: ["2025-12-29"], reason: "x" })).toEqual({
      ok: false,
      error: "closedYear",
    });
    expect(await testDb.vacationUnlockRequest.count({ where: { companyId } })).toBe(0);
  });

  it("the request reaches the admin's bell and appears in Vacation and absences; it is not repeated for the same days", async () => {
    as("marta");
    expect(
      await requestVacationUnlockAction({
        dates: ["2026-12-29", "2026-12-28"],
        reason: "Afinal preciso de trabalhar",
      }),
    ).toEqual({ ok: true, approved: false, days: 2 });
    expect(
      await requestVacationUnlockAction({ dates: ["2026-12-29", "2026-12-30"], reason: "x" }),
    ).toEqual({ ok: false, error: "alreadyRequested" });

    const [item] = await loadVacationUnlockApprovals(db(), approver("carlos"));
    expect(item).toMatchObject({
      memberId: id("marta"),
      dates: ["2026-12-28", "2026-12-29"],
      from: "2026-12-28",
      to: "2026-12-29",
      reason: "Afinal preciso de trabalhar",
    });
    expect((await countApprovals(db(), approver("carlos"))).absences).toBeGreaterThanOrEqual(1);
    // The PM neither sees nor decides vacation unlocks.
    expect(await loadVacationUnlockApprovals(db(), approver("pedro"))).toEqual([]);
    as("pedro");
    expect(await approveVacationUnlockAction({ id: item.id })).toEqual({
      ok: false,
      error: "notFound",
    });
    const bell = await loadNotifications(db(), id("carlos"));
    expect(bell.find((n) => n.type === "VACATION_UNLOCK_REQUESTED")).toMatchObject({
      from: "2026-12-28",
      to: "2026-12-29",
    });
    // The days remain vacation until the admin decides.
    expect((await year("marta")).approved).toContain("2026-12-28");
    expect(await audit("vacationUnlock.requested")).toHaveLength(1);
  });

  it("refusing requires a reason; the days stay as vacation and the person gets the reason", async () => {
    const request = await unlockRequestOf("marta");
    as("carlos");
    expect(await rejectVacationUnlockAction({ id: request.id, note: " " })).toEqual({
      ok: false,
      error: "noteRequired",
    });
    expect(await rejectVacationUnlockAction({ id: request.id, note: "Fecho de ano" })).toEqual({
      ok: true,
    });
    expect((await year("marta")).approved).toEqual(
      expect.arrayContaining(["2026-12-28", "2026-12-29"]),
    );
    const bell = await loadNotifications(db(), id("marta"));
    expect(bell.find((n) => n.type === "VACATION_UNLOCK_DECIDED")).toMatchObject({
      decision: "REJECTED",
      note: "Fecho de ano",
    });
    const admin = await loadNotifications(db(), id("carlos"));
    expect(admin.some((n) => n.type === "VACATION_UNLOCK_REQUESTED")).toBe(false);
    expect(await audit("vacationUnlock.rejected")).toHaveLength(1);
  });

  it("approving takes the days out of the vacation, returns them to the balance, opens them in the submitted week and notifies the person", async () => {
    as("ana");
    const before = (await year("ana")).balance.availableDays;
    expect(
      await requestVacationUnlockAction({ dates: ["2026-12-04"], reason: "Reunião com o cliente" }),
    ).toEqual({ ok: true, approved: false, days: 1 });
    const request = await unlockRequestOf("ana");
    as("carlos");
    expect(await approveVacationUnlockAction({ id: request.id })).toEqual({ ok: true });
    // Deciding again: it has already been handled.
    expect(await approveVacationUnlockAction({ id: request.id })).toEqual({
      ok: false,
      error: "notFound",
    });

    const ana = await year("ana");
    expect(ana.approved).not.toContain("2026-12-04");
    expect(ana.balance.availableDays).toBe(before + 1);
    // Week 49 was already submitted: Friday becomes a normal day and accepts hours.
    const week = await loadWeek(db(), id("ana"), "2026-11-30");
    expect(week.days[4].block).toBeNull();
    expect(week.editableDays).toEqual(["2026-12-04"]);
    const bell = await loadNotifications(db(), id("ana"));
    expect(bell.find((n) => n.type === "VACATION_UNLOCK_DECIDED")).toMatchObject({
      decision: "APPROVED",
      from: "2026-12-04",
    });
    expect(await audit("vacationUnlock.approved")).toHaveLength(1);
  });

  it("the unlocked day closes again when the person resubmits the week", async () => {
    const week = await loadWeek(db(), id("ana"), "2026-11-30");
    const line = week.lines.find((l) => l.target.kind === "phase")!;
    as("ana");
    expect(
      await saveCellAction({
        monday: "2026-11-30",
        lineId: line.id,
        date: "2026-12-04",
        hours: "8",
      }),
    ).toEqual({ ok: true });
    expect(await submitWeekAction({ monday: "2026-11-30" })).toMatchObject({ ok: true });
    expect((await loadWeek(db(), id("ana"), "2026-11-30")).editableDays).toEqual([]);
  });

  it("a past vacation day in an already submitted week becomes a normal day again and accepts hours", async () => {
    // Ana was on vacation from 27 to 29 Jul and submitted that week with Thursday and Friday.
    const week = await testDb.timesheetWeek.findFirstOrThrow({
      where: { memberId: id("ana"), weekStart: day("2026-07-27") },
    });
    expect(week.submittedAt).not.toBeNull();
    as("ana");
    expect(
      await requestVacationUnlockAction({ dates: ["2026-07-27"], reason: "Fui chamada para obra" }),
    ).toEqual({ ok: true, approved: false, days: 1 });
    as("carlos");
    expect(await approveVacationUnlockAction({ id: (await unlockRequestOf("ana")).id })).toEqual({
      ok: true,
    });
    const after = await loadWeek(db(), id("ana"), "2026-07-27");
    expect(after.days.map((d) => d.block).slice(0, 3)).toEqual([null, "vacation", "vacation"]);
    expect(after.editableDays).toEqual(["2026-07-27"]);
  });

  it("the admin's request for their own vacation is approved at once", async () => {
    as("carlos");
    expect(await requestVacationAction({ dates: ["2026-12-21", "2026-12-22"] })).toMatchObject({
      ok: true,
      approved: true,
    });
    expect(
      await requestVacationUnlockAction({ dates: ["2026-12-22"], reason: "Mudança de planos" }),
    ).toEqual({ ok: true, approved: true, days: 1 });
    expect((await year("carlos")).approved).toEqual(["2026-12-21"]);
    expect(await audit("vacationUnlock.requestedAndApproved")).toHaveLength(1);
  });
});

describe("direct unlock by the admin (to set a company day)", () => {
  it("the company day is refused with approved or pending vacation, and says who has it", async () => {
    // Sofia requests vacation on 23 Dec (it stays pending); Rui already has it approved.
    as("sofia");
    expect(await requestVacationAction({ dates: ["2026-12-23"] })).toMatchObject({ ok: true });
    as("carlos");
    const result = await addCalendarDayAction({
      date: "2026-12-23",
      name: "Dia da empresa",
      type: "COMPANY",
    });
    expect(result).toMatchObject({ ok: false, error: "dateHasVacation" });
    const vacations = result.ok ? [] : "vacations" in result ? result.vacations : [];
    expect(vacations.map((v) => [v.memberId, v.status])).toEqual(
      expect.arrayContaining([
        [id("rui"), "APPROVED"],
        [id("sofia"), "SUBMITTED"],
      ]),
    );
    // A municipal holiday on the same day still gets the usual refusal.
    expect(
      await addCalendarDayAction({ date: "2026-12-23", name: "Festa", type: "MUNICIPAL" }),
    ).toEqual({ ok: false, error: "dateHasRecords" });
  });

  it("only the admin unlocks directly, and never people from another company", async () => {
    const outsider = await testDb.member.findFirstOrThrow({ where: { companyId: otherCompanyId } });
    for (const who of ["pedro", "ana"]) {
      as(who);
      expect(
        await unlockVacationAction({ date: "2026-12-23", memberIds: [id("rui")], reason: "x" }),
      ).toEqual({ ok: false, error: "forbidden" });
    }
    as("carlos");
    expect(
      await unlockVacationAction({ date: "2026-12-23", memberIds: [outsider.id], reason: "x" }),
    ).toEqual({ ok: false, error: "generic" });
    expect(
      await unlockVacationAction({ date: "2026-12-23", memberIds: [id("rui")], reason: "" }),
    ).toEqual({ ok: false, error: "reasonRequired" });
    // Vacation that is only pending is not unlocked here (it is decided in Approvals).
    expect(
      await unlockVacationAction({
        date: "2026-12-23",
        memberIds: [id("rui"), id("sofia")],
        reason: "x",
      }),
    ).toEqual({ ok: false, error: "notApproved" });
    // All or nothing: Rui is still on vacation.
    expect((await year("rui")).approved).toContain("2026-12-23");
    expect(await testDb.vacationUnlockRequest.count({ where: { memberId: id("rui") } })).toBe(0);
  });

  it("the admin unlocks the 23 Dec vacation, the person is notified with the reason, and the day can now be set", async () => {
    // Sofia withdraws her request; Rui becomes inactive (the day was also blocked by him).
    const sofia = await testDb.absenceRequest.findFirstOrThrow({
      where: { memberId: id("sofia"), status: "SUBMITTED" },
    });
    as("sofia");
    expect(await withdrawVacationAction({ requestId: sofia.id })).toMatchObject({ ok: true });
    await testDb.member.update({ where: { id: id("rui") }, data: { status: "INACTIVE" } });

    as("carlos");
    expect(
      await unlockVacationAction({
        date: "2026-12-23",
        memberIds: [id("rui")],
        reason: "Dia da empresa",
      }),
    ).toEqual({ ok: true, people: 1 });
    expect(await vacationDays("rui", "CANCELLED")).toEqual(["2026-12-23"]);
    expect((await year("rui")).approved).toContain("2026-12-24");
    const bell = await loadNotifications(db(), id("rui"));
    expect(bell.find((n) => n.type === "VACATION_UNLOCKED")).toMatchObject({
      from: "2026-12-23",
      note: "Dia da empresa",
    });
    expect(await audit("vacation.unlocked")).toHaveLength(1);

    expect(
      await addCalendarDayAction({ date: "2026-12-23", name: "Dia da empresa", type: "COMPANY" }),
    ).toEqual({ ok: true });
    await testDb.member.update({ where: { id: id("rui") }, data: { status: "ACTIVE" } });
  });

  it("a pending unlock request for the day prevents the direct unlock", async () => {
    as("marta");
    expect(
      await requestVacationUnlockAction({ dates: ["2026-12-30"], reason: "Preciso do dia" }),
    ).toMatchObject({ ok: true });
    as("carlos");
    expect(
      await unlockVacationAction({ date: "2026-12-30", memberIds: [id("marta")], reason: "x" }),
    ).toEqual({ ok: false, error: "alreadyRequested" });
    expect((await year("marta")).approved).toContain("2026-12-30");
  });
});

describe("isolation between companies", () => {
  it("deciding with the id of another company's request changes nothing", async () => {
    const outsider = await testDb.member.findFirstOrThrow({ where: { companyId: otherCompanyId } });
    const foreign = await testDb.vacationUnlockRequest.create({
      data: {
        companyId: otherCompanyId,
        memberId: outsider.id,
        dates: [day("2026-12-30")],
        reason: "Noutra empresa",
      },
    });
    as("carlos");
    expect(await approveVacationUnlockAction({ id: foreign.id })).toEqual({
      ok: false,
      error: "notFound",
    });
    expect(await rejectVacationUnlockAction({ id: foreign.id, note: "x" })).toEqual({
      ok: false,
      error: "notFound",
    });
    expect(
      (await testDb.vacationUnlockRequest.findUniqueOrThrow({ where: { id: foreign.id } })).status,
    ).toBe("SUBMITTED");
  });

  it("withdrawing with the id of another company's vacation request changes nothing", async () => {
    const outsider = await testDb.member.findFirstOrThrow({ where: { companyId: otherCompanyId } });
    const vacationType = await testDb.absenceType.create({
      data: { companyId: otherCompanyId, name: "Férias", systemKey: "VACATION" },
    });
    const request = await testDb.absenceRequest.create({
      data: {
        companyId: otherCompanyId,
        memberId: outsider.id,
        absenceTypeId: vacationType.id,
        startDate: day("2026-12-30"),
        endDate: day("2026-12-30"),
      },
    });
    as("ana");
    expect(await withdrawVacationAction({ requestId: request.id })).toEqual({
      ok: false,
      error: "notFound",
    });
    expect(
      (await testDb.absenceRequest.findUniqueOrThrow({ where: { id: request.id } })).status,
    ).toBe("SUBMITTED");
  });
});
