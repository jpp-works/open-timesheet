import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";

// Vacation calendar with the seed (Main.dc.html; today = 3 Dec 2026).

const session = vi.hoisted(() => ({ ctx: null as unknown }));
// The email warning is tested separately (email-warning.int.test.ts).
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

const { requestVacationAction } = await import("./vacation");
const { loadVacationYear } = await import("@/server/data/vacation");
const { scopeToCompany } = await import("@/server/data/scoped");

let companyId: string;
let member: Map<string, string>;
const as = (who: string, role = "USER") => {
  session.ctx = { kind: "member", memberId: member.get(who), companyId, userId: "u", role };
};
const year = (who: string) =>
  loadVacationYear(scopeToCompany(testDb, companyId), member.get(who)!, 2026);

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  companyId = seeded.companyId;
  member = seeded.memberIds as Map<string, string>;
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

describe("vacation calendar", () => {
  it("prototype balance: 6 days available · 4 pending", async () => {
    const ana = await year("ana");
    expect(ana.balance).toEqual({
      baseDays: 25,
      carriedOverDays: 3,
      approvedDays: 18,
      pendingDays: 4,
      availableDays: 6,
    });
    expect(ana.pending).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"]);
    expect(ana.approved).toContain("2026-12-04");
  });

  it("colleagues on vacation (vacation only, active colleagues only)", async () => {
    const ana = await year("ana");
    expect(ana.colleagues["2026-12-28"]).toEqual(["Marta Silva", "Rui Costa"]);
    // The person's own vacation does not appear as a colleague's.
    expect(ana.colleagues["2026-08-10"]).toEqual(["Rui Costa"]);
    expect(ana.colleagues["2026-12-04"]).toBeUndefined();
    // Other absences (João's day off) are not shown.
    expect(ana.colleagues["2026-12-24"]).toEqual(["Rui Costa"]); // without João
  });

  it("a request from 7 to 10 Dec skips the public holiday on the 8th and stays in a single period", async () => {
    as("ana");
    expect(
      await requestVacationAction({
        dates: ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"],
      }),
    ).toEqual({ ok: true, approved: false, days: 3 });
    const requests = await testDb.absenceRequest.findMany({
      where: { memberId: member.get("ana"), startDate: new Date("2026-12-07") },
      include: { absences: true },
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ status: "SUBMITTED", endDate: new Date("2026-12-10") });
    expect(requests[0].absences.map((a) => a.hoursTenths)).toEqual([80, 80, 80]);
    const notified = await testDb.notification.findMany({ where: { entityId: requests[0].id } });
    expect(notified.map((n) => [n.type, n.recipientId])).toEqual([
      ["ABSENCE_REQUESTED", member.get("carlos")],
    ]);
    expect((await year("ana")).balance).toMatchObject({ pendingDays: 7, availableDays: 3 });
  });

  it("refuses above the balance, past days, already taken days or no working days", async () => {
    as("ana");
    const four = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"];
    expect(await requestVacationAction({ dates: four })).toEqual({
      ok: false,
      error: "exceedsBalance",
    });
    expect(await requestVacationAction({ dates: ["2026-12-02"] })).toEqual({
      ok: false,
      error: "past",
    });
    expect(await requestVacationAction({ dates: ["2026-12-28"] })).toEqual({
      ok: false,
      error: "taken",
    });
    expect(await requestVacationAction({ dates: ["2026-12-12"] })).toEqual({
      ok: false,
      error: "empty",
    });
  });

  it("refuses a day with an absence recorded in the grid", async () => {
    as("ana");
    const ana = member.get("ana")!;
    const type = await testDb.absenceType.findFirstOrThrow({
      where: { companyId, systemKey: null, archivedAt: null },
    });
    const week = await testDb.timesheetWeek.create({
      data: { companyId, memberId: ana, weekStart: new Date("2026-12-21") },
    });
    const line = await testDb.timesheetLine.create({
      data: { companyId, weekId: week.id, absenceTypeId: type.id, position: 0 },
    });
    await testDb.absence.create({
      data: {
        companyId,
        memberId: ana,
        absenceTypeId: type.id,
        lineId: line.id,
        date: new Date("2026-12-22"),
        hoursTenths: 80,
      },
    });
    expect(await requestVacationAction({ dates: ["2026-12-22"] })).toEqual({
      ok: false,
      error: "hasHours",
    });
  });

  it("separate days become separate requests", async () => {
    as("joao");
    expect(await requestVacationAction({ dates: ["2026-12-14", "2026-12-16"] })).toMatchObject({
      ok: true,
      days: 2,
    });
    expect(
      await testDb.absenceRequest.count({
        where: {
          memberId: member.get("joao"),
          startDate: { in: [new Date("2026-12-14"), new Date("2026-12-16")] },
        },
      }),
    ).toBe(2);
  });

  it("part-time: each vacation day fills in 4 h", async () => {
    as("ines");
    expect(await requestVacationAction({ dates: ["2026-12-14"] })).toMatchObject({ ok: true });
    const absence = await testDb.absence.findFirstOrThrow({
      where: { memberId: member.get("ines"), date: new Date("2026-12-14") },
    });
    expect(absence.hoursTenths).toBe(40);
  });

  it("the admin's vacation is approved on request", async () => {
    as("carlos", "ADMIN");
    expect(await requestVacationAction({ dates: ["2026-12-21"] })).toEqual({
      ok: true,
      approved: true,
      days: 1,
    });
    expect((await year("carlos")).approved).toContain("2026-12-21");
  });
});
